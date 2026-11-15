"""Check the current Python environment and encode one synthetic proposal.

No database records are read or changed. The configured model may be downloaded
if it is not already cached. Run using the same Python executable as the API.
"""
from importlib.metadata import PackageNotFoundError, version
import os
from pathlib import Path
import sys
import traceback


def main():
    backend_dir = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(backend_dir))
    # Settings load backend/.env even when this script is run from the repo root.
    os.chdir(backend_dir)
    print(f"Python: {sys.executable}", flush=True)
    print(f"Python version: {sys.version.split()[0]}", flush=True)
    for package in ("torch", "sentence-transformers", "transformers", "huggingface-hub", "numpy"):
        try:
            installed = version(package)
        except PackageNotFoundError:
            installed = "NOT INSTALLED"
        print(f"{package}: {installed}", flush=True)

    try:
        import numpy as np

        from app.core.config import get_settings
        from app.services.topic_similarity import encode_proposals, get_topic_model, proposal_text

        print(f"Configured model: {get_settings().topic_similarity_model}", flush=True)
        print("Loading model and encoding a synthetic proposal...", flush=True)
        get_topic_model()
        vectors = encode_proposals([proposal_text(
            "Library room booking system",
            "Students reserve study rooms and view available booking times.",
            "A working reservation website with an administrator dashboard.",
        )])
        if vectors.ndim != 2 or vectors.shape[0] != 1 or vectors.shape[1] == 0:
            raise ValueError(f"Unexpected embedding shape: {vectors.shape}")
        norm = float(np.linalg.norm(vectors[0]))
        if not np.isfinite(vectors).all() or not np.isclose(norm, 1.0, atol=1e-6):
            raise ValueError("The model did not produce a finite, normalized embedding.")
        print(f"PASS: {vectors.shape[1]}-dimension embedding; norm={norm:.6f}", flush=True)
        return 0
    except Exception as error:
        print("FAIL: similarity screening is unavailable in this Python environment.", flush=True)
        # Include the chained import/DLL/download error hidden by the public API.
        traceback.print_exception(error, file=sys.stdout)
        return 1


if __name__ == "__main__":
    sys.exit(main())
