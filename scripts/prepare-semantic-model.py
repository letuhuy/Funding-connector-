"""Package a pinned MIT-licensed Model2Vec model for private browser inference.
No live inference API, account, or credentials. Run in CI/Kaggle with network once.
"""
import argparse
import array
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import time
import urllib.request

MODEL = "minishlab/potion-base-8M"
REVISION = "bf8b056651a2c21b8d2565580b8569da283cab23"
ROOT = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/"

def get(name, directory):
    path = directory / name
    if not path.exists():
        for attempt in range(3):
            try:
                with urllib.request.urlopen(ROOT + name, timeout=90) as r:
                    payload = r.read(45_000_000)
                path.write_bytes(payload)
                break
            except Exception:
                if attempt == 2: raise
                time.sleep(2 ** attempt)
    return path

def digest(path):
    b = path.read_bytes()
    return {"bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path("public/semantic-model"))
    parser.add_argument("--source", type=Path, help="Optional directory of the pinned source artifacts")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        directory = args.source or Path(tmp)
        directory.mkdir(parents=True, exist_ok=True)
        tok = json.loads(get("tokenizer.json", directory).read_text())
        conf = json.loads(get("config.json", directory).read_text())
        raw = get("model.safetensors", directory).read_bytes()
        assert conf["hidden_dim"] == 256 and conf["normalize"] is True
        assert tok["model"]["type"] == "WordPiece", tok["model"]["type"]
        assert tok["normalizer"]["type"] == "BertNormalizer", tok["normalizer"]
        assert tok["pre_tokenizer"]["type"] == "BertPreTokenizer"
        assert tok["normalizer"]["lowercase"], "Expected uncased tokenizer"
        vocab = tok["model"]["vocab"]
        n = struct.unpack_from("<Q", raw)[0]
        header = json.loads(raw[8:8+n])
        candidates = [v for k,v in header.items() if k != "__metadata__" and len(v.get("shape", [])) == 2 and v["shape"][1] == 256]
        assert len(candidates) == 1, list(header)
        info = candidates[0]
        rows, dims = info["shape"]
        assert info["dtype"] == "F32" and rows == max(vocab.values()) + 1
        start, stop = info["data_offsets"]
        weights = array.array("f"); weights.frombytes(raw[8+n+start:8+n+stop])
        if sys.byteorder != "little": weights.byteswap()
        assert len(weights) == rows * dims
        scales = array.array("f")
        packed = array.array("b")
        for i in range(0, len(weights), dims):
            row = weights[i:i+dims]
            peak = max(abs(x) for x in row)
            if not math.isfinite(peak): raise ValueError("Nonfinite model row")
            scale = peak / 127 or 1.0
            scales.append(scale)
            packed.extend(max(-127, min(127, round(x / scale))) for x in row)
        if sys.byteorder != "little": scales.byteswap()
        out = args.out; out.mkdir(parents=True, exist_ok=True)
        (out / "weights.bin").write_bytes(packed.tobytes())
        (out / "scales.bin").write_bytes(scales.tobytes())
        (out / "vocab.json").write_text(json.dumps(vocab, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        # Real upstream tokenizer + float matrix reference for browser parity.
        from tokenizers import Tokenizer
        tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        cases = ["evolution of cooperation", "research on cancer treatments", "biologists and archaeologists",
                 "Café, naïve: genomic research.", "human cooperation and cultural evolution",
                 "地球 and climate-change", "extraterrestrial astrophysics"]
        unk = vocab[tok["model"]["unk_token"]]
        special = {x["id"] for x in tok.get("added_tokens", []) if x.get("special")}
        references = []
        for text in cases:
            ids = [i for i in tokenizer.encode(text, add_special_tokens=False).ids if i != unk and i not in special][:256]
            vec = [sum(weights[i*dims+j] for i in ids) for j in range(dims)]
            norm = math.sqrt(sum(x*x for x in vec))
            references.append({"text":text,"ids":ids,"vector":[x/norm if norm else 0 for x in vec]})
        (out / "reference.json").write_text(json.dumps(references,separators=(",", ":")), encoding="utf-8")
        files = {name: digest(out/name) for name in ["weights.bin","scales.bin","vocab.json","reference.json"]}
        manifest = {"version":1,"model":MODEL,"revision":REVISION,"license":"MIT","rows":rows,"dimensions":dims,
                    "quantization":"per-row-symmetric-int8","normalizer":tok["normalizer"],
                    "prefix":tok["model"]["continuing_subword_prefix"],"maxWordChars":tok["model"]["max_input_chars_per_word"],
                    "unk":unk,"special":sorted(special),"maxTokens":256,"files":files,
                    "sourceSha256":{name:digest(directory/name)["sha256"] for name in ["model.safetensors","tokenizer.json","config.json"]}}
        (out / "manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
        (out / "MODEL-NOTICE.txt").write_text(f"Potion 8M by MinishLab — MIT-licensed pretrained Model2Vec weights.\nSource: https://huggingface.co/{MODEL}/tree/{REVISION}\nBrowser conversion: row-wise int8 quantization; WordPiece tokenization and normalized mean pooling.\n",encoding="utf-8")
        print(f"Prepared {MODEL}@{REVISION}: {rows} x {dims}, {sum(x['bytes'] for x in files.values())/1e6:.2f} MB")
if __name__ == "__main__":
    main()
