//! Offline text recognition with the recognizers installed in Windows.

use tauri::ipc::{InvokeBody, Request};

const MAX_SIDE: u32 = 2600;

/// Takes one rendered page as 8-bit grayscale pixels, with its size in the headers.
#[tauri::command(async)]
pub fn ocr_page(request: Request<'_>) -> Result<String, String> {
    let size = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u32>().ok())
            .filter(|value| (1..=MAX_SIDE).contains(value))
            .ok_or_else(|| "Invalid page size.".to_string())
    };
    let (width, height) = (size("x-width")?, size("x-height")?);
    let InvokeBody::Raw(pixels) = request.body() else {
        return Err("Invalid page image.".into());
    };
    if pixels.len() != width as usize * height as usize {
        return Err("Invalid page image.".into());
    }
    recognize(pixels, width, height)
}

#[cfg(windows)]
fn recognize(pixels: &[u8], width: u32, height: u32) -> Result<String, String> {
    use windows::{
        Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Security::Cryptography::CryptographicBuffer,
    };

    // Prefer the user's language, then any other installed recognizer.
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .or_else(|_| {
            let language = OcrEngine::AvailableRecognizerLanguages()?.GetAt(0)?;
            OcrEngine::TryCreateFromLanguage(&language)
        })
        .map_err(|_| "No Windows OCR language is installed.".to_string())?;

    let read = || -> windows::core::Result<Option<String>> {
        let limit = OcrEngine::MaxImageDimension()?;
        if width > limit || height > limit {
            return Ok(None);
        }
        let buffer = CryptographicBuffer::CreateFromByteArray(pixels)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Gray8, width as i32, height as i32)?;
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            lines.push(line.Text()?.to_string());
        }
        bitmap.Close()?;
        Ok(Some(lines.join("\n")))
    };
    match read() {
        Ok(Some(text)) => Ok(text),
        Ok(None) => Err("The page is too large for Windows OCR.".into()),
        Err(err) => Err(format!("Windows OCR could not read the page ({}).", err.code())),
    }
}

#[cfg(not(windows))]
fn recognize(_pixels: &[u8], _width: u32, _height: u32) -> Result<String, String> {
    Err("OCR is available on Windows only.".into())
}
