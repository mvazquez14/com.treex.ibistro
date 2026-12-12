"""Generate iBistro PWA icons from brand art into frontend/public/pwa and backend/app/static/pwa."""

from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    ROOT / "frontend" / "public" / "assets" / "images" / "ibistro.png",
    ROOT / "frontend" / "public" / "assets" / "images" / "ibistro-logo.png",
]
OUT_DIRS = [
    ROOT / "frontend" / "public" / "pwa",
    ROOT / "backend" / "app" / "static" / "pwa",
]
BG = (6, 6, 4, 255)  # #060604


def load_logo() -> Image.Image:
    for path in SOURCES:
        if path.is_file():
            return Image.open(path).convert("RGBA")
    raise FileNotFoundError("No brand logo found under frontend/public/assets/images/")


def fit_on_canvas(logo: Image.Image, size: int, scale: float = 1.0) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BG)
    max_side = max(1, int(size * scale))
    fitted = logo.copy()
    fitted.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    x = (size - fitted.width) // 2
    y = (size - fitted.height) // 2
    canvas.paste(fitted, (x, y), fitted)
    return canvas.convert("RGBA")


def write_png(image: Image.Image, name: str) -> None:
    for out_dir in OUT_DIRS:
        out_dir.mkdir(parents=True, exist_ok=True)
        target = out_dir / name
        # Apple touch / maskable should be opaque RGB
        if name in {"apple-touch-icon.png", "icon-maskable-512.png"}:
            rgb = Image.new("RGB", image.size, BG[:3])
            rgb.paste(image, mask=image.split()[-1] if image.mode == "RGBA" else None)
            rgb.save(target, format="PNG", optimize=True)
        else:
            image.save(target, format="PNG", optimize=True)
        print(f"wrote {target}")


def main() -> None:
    logo = load_logo()
    write_png(fit_on_canvas(logo, 192, scale=0.92), "icon-192.png")
    write_png(fit_on_canvas(logo, 512, scale=0.92), "icon-512.png")
    write_png(fit_on_canvas(logo, 512, scale=0.80), "icon-maskable-512.png")
    write_png(fit_on_canvas(logo, 180, scale=0.88), "apple-touch-icon.png")


if __name__ == "__main__":
    main()
