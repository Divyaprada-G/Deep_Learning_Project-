# Deep Learning Exploration & Training Guide

This guide documents the reproducible workflow for dataset generation, training, evaluation, and verification of the three Deep Learning models.

## 1. Dataset Generation & Validation
```bash
python datasets/generate_dataset.py --intervals 2400 --raw-rows 6000 --seed 42
python datasets/validate_dataset.py
```

## 2. Train All Models
```bash
python app/training/run_all.py --epochs 40 --batch-size 32 --sequence-length 12 --horizon 1
```

Or train individually:
```bash
python app/training/train_lstm.py --epochs 40 --batch-size 32 --sequence-length 12 --horizon 1
python app/training/train_dnn.py --epochs 40 --batch-size 32
python app/training/train_autoencoder.py --epochs 40 --batch-size 32 --percentile 95.0
```

## 3. Evaluate All Models & Generate Research Plots
```bash
python app/evaluation/run_all.py
```

Outputs saved to `results/`:
- `lstm_loss_curve.png`, `lstm_actual_vs_predicted.png`, `lstm_metrics.json`
- `dnn_loss_curve.png`, `dnn_confusion_matrix.png`, `dnn_classification_report.txt`, `dnn_metrics.json`
- `autoencoder_loss_curve.png`, `autoencoder_reconstruction_error_dist.png`, `autoencoder_anomaly_examples.json`, `autoencoder_metrics.json`
