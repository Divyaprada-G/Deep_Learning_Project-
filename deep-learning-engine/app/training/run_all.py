import argparse
from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    DEFAULT_BATCH_SIZE,
    DEFAULT_EPOCHS,
    DEFAULT_PREDICTION_HORIZON,
    DEFAULT_SEQUENCE_LENGTH,
)
from app.training.train_autoencoder import train_autoencoder_model
from app.training.train_dnn import train_dnn_model
from app.training.train_lstm import train_lstm_model


def main() -> None:
    parser = argparse.ArgumentParser(description="Train all three Deep Learning models.")
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument("--sequence-length", type=int, default=DEFAULT_SEQUENCE_LENGTH)
    parser.add_argument("--horizon", type=int, default=DEFAULT_PREDICTION_HORIZON)
    args = parser.parse_args()

    train_lstm_model(
        epochs=args.epochs,
        batch_size=args.batch_size,
        sequence_length=args.sequence_length,
        horizon=args.horizon,
    )
    train_dnn_model(epochs=args.epochs, batch_size=args.batch_size)
    train_autoencoder_model(epochs=args.epochs, batch_size=args.batch_size)


if __name__ == "__main__":
    main()
