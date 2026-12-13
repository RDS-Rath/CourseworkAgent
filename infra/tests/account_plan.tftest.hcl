mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111111111111" }
  }
}

mock_provider "external" {}

run "active_free_plan" {
  command = plan
  override_data {
    target = data.external.free_plan
    values = { result = { account = "111111111111", plan = "FREE", status = "ACTIVE" } }
  }
}

run "paid_plan" {
  command = plan
  override_data {
    target = data.external.free_plan
    values = { result = { account = "111111111111", plan = "PAID", status = "ACTIVE" } }
  }
  expect_failures = [data.external.free_plan]
}

run "expired_plan" {
  command = plan
  override_data {
    target = data.external.free_plan
    values = { result = { account = "111111111111", plan = "FREE", status = "EXPIRED" } }
  }
  expect_failures = [data.external.free_plan]
}

run "different_accounts" {
  command = plan
  override_data {
    target = data.external.free_plan
    values = { result = { account = "222222222222", plan = "FREE", status = "ACTIVE" } }
  }
  expect_failures = [data.external.free_plan]
}
