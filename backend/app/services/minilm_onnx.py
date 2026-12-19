"""CPU inference for the default MiniLM model in the deployment image."""

from threading import Lock

import numpy as np

from app.core.config import DEFAULT_TOPIC_MODEL


MODEL_REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"


def model_files(*, local_files_only: bool = True) -> tuple[str, str]:
    from huggingface_hub import hf_hub_download

    options = {"revision": MODEL_REVISION, "token": False, "local_files_only": local_files_only}
    return (
        hf_hub_download(DEFAULT_TOPIC_MODEL, "tokenizer.json", **options),
        hf_hub_download(DEFAULT_TOPIC_MODEL, "onnx/model.onnx", **options),
    )


class MiniLMTokenizer:
    def __init__(self, tokenizer):
        self.tokenizer = tokenizer

    def num_special_tokens_to_add(self, pair: bool) -> int:
        return self.tokenizer.num_special_tokens_to_add(pair)

    def encode(self, text: str, *, add_special_tokens: bool, **_options) -> list[int]:
        return self.tokenizer.encode(text, add_special_tokens=add_special_tokens).ids

    def decode(self, tokens: list[int], *, skip_special_tokens: bool) -> str:
        return self.tokenizer.decode(tokens, skip_special_tokens=skip_special_tokens)


class MiniLMOnnx:
    max_seq_length = 256

    def __init__(self):
        from onnxruntime import InferenceSession, SessionOptions
        from tokenizers import Tokenizer

        tokenizer_path, model_path = model_files()
        tokenizer = Tokenizer.from_file(tokenizer_path)
        tokenizer.no_truncation()
        tokenizer.no_padding()
        self.tokenizer = MiniLMTokenizer(tokenizer)
        self._batch_tokenizer = Tokenizer.from_file(tokenizer_path)
        self._batch_tokenizer.enable_truncation(max_length=self.max_seq_length)
        self._batch_tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")

        options = SessionOptions()
        options.intra_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
        self._session = InferenceSession(model_path, options, providers=["CPUExecutionProvider"])
        self._inference_lock = Lock()

    def encode(self, texts) -> np.ndarray:
        # Keep temporary tensors bounded even when reviewing many titles at once.
        vectors = []
        for start in range(0, len(texts), 4):
            batch = self._batch_tokenizer.encode_batch([text.strip() for text in texts[start:start + 4]])
            mask = np.array([tokens.attention_mask for tokens in batch], dtype=np.int64)
            inputs = {
                "input_ids": np.array([tokens.ids for tokens in batch], dtype=np.int64),
                "attention_mask": mask,
                "token_type_ids": np.array([tokens.type_ids for tokens in batch], dtype=np.int64),
            }
            with self._inference_lock:
                hidden_states, = self._session.run(["last_hidden_state"], inputs)
            weights = mask[:, :, None].astype(np.float32)
            pooled = (hidden_states * weights).sum(axis=1) / weights.sum(axis=1)
            vectors.append(pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12))
        return np.concatenate(vectors) if vectors else np.empty((0, 384), dtype=np.float32)
