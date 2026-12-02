from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.evaluation.evaluate_autoencoder import evaluate_autoencoder_model
from app.evaluation.evaluate_dnn import evaluate_dnn_model
from app.evaluation.evaluate_lstm import evaluate_lstm_model


def main() -> None:
    evaluate_lstm_model()
    evaluate_dnn_model()
    evaluate_autoencoder_model()


if __name__ == "__main__":
    main()
