"""Keep the entry point used by installed Windows release validators."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    backend = Path(__file__).resolve().parents[2] / "qiaozora-backend" / "admin"
    runpy.run_path(str(backend / "scripts" / Path(__file__).name), run_name="__main__")
