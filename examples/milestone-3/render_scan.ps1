# Render the synthetic page with the Windows Arial font to a grayscale pixel stream.
Add-Type -AssemblyName System.Drawing
$lines = [Console]::In.ReadToEnd() | ConvertFrom-Json
$bitmap = [Drawing.Bitmap]::new(1530, 1980, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$font = [Drawing.Font]::new("Arial", 34, [Drawing.GraphicsUnit]::Pixel)
try {
    $graphics.Clear([Drawing.Color]::White)
    $graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $y = 130
    foreach ($line in $lines) {
        $graphics.DrawString($line, $font, [Drawing.Brushes]::Black, 100, $y)
        $y += 62
    }
    $rect = [Drawing.Rectangle]::new(0, 0, $bitmap.Width, $bitmap.Height)
    $data = $bitmap.LockBits($rect, [Drawing.Imaging.ImageLockMode]::ReadOnly, $bitmap.PixelFormat)
    try {
        $bytes = [byte[]]::new($data.Stride * $bitmap.Height)
        [Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
        [Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)
    } finally { $bitmap.UnlockBits($data) }
} finally {
    $font.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
}
