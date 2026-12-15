use std::{fs, path::Path};

const ICON_PATH: &str = "icons/icon.ico";
const SIZES: [u32; 6] = [16, 24, 32, 48, 64, 256];
const SAMPLES: u32 = 4;

fn main() {
    write_icon(Path::new(ICON_PATH));
    tauri_build::build();
}

/// Generates the app icon (a purple tile with a white layers glyph) so the
/// repository needs no binary assets. Only rewrites the file when it changes.
fn write_icon(path: &Path) {
    let images: Vec<Vec<u8>> = SIZES.iter().map(|&size| ico_image(size)).collect();

    let mut ico = Vec::new();
    ico.extend_from_slice(&0u16.to_le_bytes());
    ico.extend_from_slice(&1u16.to_le_bytes());
    ico.extend_from_slice(&(SIZES.len() as u16).to_le_bytes());
    let mut offset = 6 + 16 * SIZES.len() as u32;
    for (&size, image) in SIZES.iter().zip(&images) {
        let dim = if size >= 256 { 0 } else { size as u8 };
        ico.extend_from_slice(&[dim, dim, 0, 0]);
        ico.extend_from_slice(&1u16.to_le_bytes());
        ico.extend_from_slice(&32u16.to_le_bytes());
        ico.extend_from_slice(&(image.len() as u32).to_le_bytes());
        ico.extend_from_slice(&offset.to_le_bytes());
        offset += image.len() as u32;
    }
    for image in &images {
        ico.extend_from_slice(image);
    }

    if fs::read(path).map_or(true, |existing| existing != ico) {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).expect("failed to create icons directory");
        }
        fs::write(path, ico).expect("failed to write app icon");
    }
}

/// One ICO entry: BITMAPINFOHEADER, bottom-up BGRA pixels, then an empty AND mask.
fn ico_image(size: u32) -> Vec<u8> {
    let mask_row = size.div_ceil(32) * 4;
    let mut out = Vec::with_capacity((40 + size * size * 4 + mask_row * size) as usize);
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(size as i32).to_le_bytes());
    out.extend_from_slice(&((size * 2) as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(size * size * 4).to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    for row in (0..size).rev() {
        for col in 0..size {
            let [r, g, b, a] = pixel(col, row, size);
            out.extend_from_slice(&[b, g, r, a]);
        }
    }
    out.resize(out.len() + (mask_row * size) as usize, 0);
    out
}

fn pixel(col: u32, row: u32, size: u32) -> [u8; 4] {
    let mut rgb = [0f32; 3];
    let mut covered = 0u32;
    for sy in 0..SAMPLES {
        for sx in 0..SAMPLES {
            let x = (col as f32 + (sx as f32 + 0.5) / SAMPLES as f32) / size as f32;
            let y = (row as f32 + (sy as f32 + 0.5) / SAMPLES as f32) / size as f32;
            if !in_tile(x, y) {
                continue;
            }
            covered += 1;
            let glyph = glyph_opacity(x, y);
            let top = [117.0, 90.0, 220.0];
            let bottom = [90.0, 63.0, 196.0];
            for i in 0..3 {
                let base = top[i] + (bottom[i] - top[i]) * y;
                rgb[i] += base + (255.0 - base) * glyph;
            }
        }
    }
    if covered == 0 {
        return [0, 0, 0, 0];
    }
    let n = covered as f32;
    let alpha = n / (SAMPLES * SAMPLES) as f32 * 255.0;
    [
        (rgb[0] / n).round() as u8,
        (rgb[1] / n).round() as u8,
        (rgb[2] / n).round() as u8,
        alpha.round() as u8,
    ]
}

fn in_tile(x: f32, y: f32) -> bool {
    const HALF: f32 = 0.47;
    const RADIUS: f32 = 0.22;
    let qx = ((x - 0.5).abs() - (HALF - RADIUS)).max(0.0);
    let qy = ((y - 0.5).abs() - (HALF - RADIUS)).max(0.0);
    qx * qx + qy * qy <= RADIUS * RADIUS
}

fn glyph_opacity(x: f32, y: f32) -> f32 {
    if (x - 0.5).abs() / 0.27 + (y - 0.34).abs() / 0.135 <= 1.0 {
        1.0
    } else if on_chevron(x, y, 0.50) {
        0.86
    } else if on_chevron(x, y, 0.63) {
        0.66
    } else {
        0.0
    }
}

fn on_chevron(x: f32, y: f32, top: f32) -> bool {
    let left = segment_distance(x, y, (0.23, top), (0.5, top + 0.135));
    let right = segment_distance(x, y, (0.5, top + 0.135), (0.77, top));
    left.min(right) <= 0.032
}

fn segment_distance(px: f32, py: f32, a: (f32, f32), b: (f32, f32)) -> f32 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let t = (((px - a.0) * dx + (py - a.1) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
    let (cx, cy) = (a.0 + t * dx, a.1 + t * dy);
    ((px - cx).powi(2) + (py - cy).powi(2)).sqrt()
}
