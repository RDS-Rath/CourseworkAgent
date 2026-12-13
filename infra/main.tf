terraform {
  required_version = ">= 1.6"
  required_providers {
    external = {
      source  = "hashicorp/external"
      version = "~> 2.3"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

data "aws_caller_identity" "deployment" {}

# The AWS provider has no Free Tier plan data source. Only return string fields
# from the CLI, and confirm both credential chains resolved to the same account.
data "external" "free_plan" {
  program = [
    "aws", "freetier", "get-account-plan-state",
    "--region", "us-east-1", "--no-cli-pager", "--output", "json",
    "--query", "{account:accountId,plan:accountPlanType,status:accountPlanStatus}"
  ]

  lifecycle {
    postcondition {
      condition = (
        self.result.account == data.aws_caller_identity.deployment.account_id &&
        self.result.plan == "FREE" && self.result.status == "ACTIVE"
      )
      error_message = "Deployment requires an active AWS Free plan for the same account in Terraform and the AWS CLI. Use demo mode if the plan cannot be verified."
    }
  }
}

variable "region" {
  default = "eu-west-2"
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "CourseworkAgent" }
  }
}

resource "aws_s3_bucket" "storage" {
  for_each      = toset(["web", "briefs"])
  bucket_prefix = "coursework-${each.key}-"
}

resource "aws_s3_bucket_public_access_block" "private" {
  for_each                = aws_s3_bucket.storage
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_cloudfront_origin_access_control" "web" {
  name                              = aws_s3_bucket.storage["web"].id
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "web" {
  enabled             = true
  default_root_object = "index.html"
  price_class         = "PriceClass_100"
  origin {
    origin_id                = "web"
    domain_name              = aws_s3_bucket.storage["web"].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.web.id
  }
  default_cache_behavior {
    target_origin_id       = "web"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    min_ttl                = 0
    default_ttl            = 300
    max_ttl                = 86400
    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }
  }
  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.storage["web"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.storage["web"].arn}/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.web.arn } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.private]
}

locals {
  origin = "https://${aws_cloudfront_distribution.web.domain_name}"
  name   = aws_s3_bucket.storage["briefs"].id
}

resource "aws_s3_bucket_cors_configuration" "briefs" {
  bucket = aws_s3_bucket.storage["briefs"].id
  cors_rule {
    allowed_methods = ["POST"]
    allowed_origins = [local.origin]
    allowed_headers = ["content-type"]
    max_age_seconds = 300
  }
}

resource "aws_cognito_user_pool" "users" {
  name                     = local.name
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  user_pool_tier           = "LITE"
  admin_create_user_config {
    allow_admin_create_user_only = true
  }
}

resource "aws_cognito_user_pool_domain" "login" {
  domain       = local.name
  user_pool_id = aws_cognito_user_pool.users.id
}

resource "aws_cognito_user_pool_client" "web" {
  name                                 = "dashboard"
  user_pool_id                         = aws_cognito_user_pool.users.id
  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = ["${local.origin}/"]
  logout_urls                          = ["${local.origin}/"]
  prevent_user_existence_errors        = "ENABLED"
}

resource "aws_dynamodb_table" "assignments" {
  name           = local.name
  billing_mode   = "PROVISIONED"
  read_capacity  = 5
  write_capacity = 5
  hash_key       = "owner"
  range_key      = "id"
  attribute {
    name = "owner"
    type = "S"
  }
  attribute {
    name = "id"
    type = "S"
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 7
}

resource "aws_iam_role" "api" {
  name = local.name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "api" {
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
        Resource = aws_dynamodb_table.assignments.arn
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = "${aws_s3_bucket.storage["briefs"].arn}/uploads/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.storage["briefs"].arn
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.api.arn}:*"
      }
    ]
  })
}

resource "aws_lambda_function" "api" {
  function_name    = local.name
  role             = aws_iam_role.api.arn
  runtime          = "python3.13"
  handler          = "coursework_agent.entrypoints.http.handler"
  filename         = "${path.module}/../dist/api.zip"
  source_code_hash = filebase64sha256("${path.module}/../dist/api.zip")
  memory_size      = 256
  timeout          = 20
  environment {
    variables = {
      TABLE_NAME   = aws_dynamodb_table.assignments.name
      BUCKET_NAME  = aws_s3_bucket.storage["briefs"].id
      USER_POOL_ID = aws_cognito_user_pool.users.id
      CLIENT_ID    = aws_cognito_user_pool_client.web.id
    }
  }
  depends_on = [aws_iam_role_policy.api]
}

resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE"
  cors {
    allow_methods = ["GET", "POST"]
    allow_origins = [local.origin]
    allow_headers = ["authorization", "content-type"]
  }
}

output "frontend_config" {
  value = {
    VITE_API_URL      = aws_lambda_function_url.api.function_url
    VITE_CLIENT_ID    = aws_cognito_user_pool_client.web.id
    VITE_USER_POOL_ID = aws_cognito_user_pool.users.id
    VITE_AUTH_URL     = "https://${aws_cognito_user_pool_domain.login.domain}.auth.${var.region}.amazoncognito.com"
  }
}

output "web_bucket" {
  value = aws_s3_bucket.storage["web"].id
}

output "dashboard" {
  value = local.origin
}
