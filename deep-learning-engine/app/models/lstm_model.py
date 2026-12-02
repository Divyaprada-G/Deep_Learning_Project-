from typing import Tuple

import numpy as np
import tensorflow as tf
from tensorflow.keras import Model, regularizers
from tensorflow.keras.layers import Dense, Dropout, Input, LSTM


def build_lstm_forecaster(
    sequence_length: int,
    num_features: int,
    dropout_rate: float = 0.2,
    l2_reg: float = 1e-4,
    learning_rate: float = 1e-3,
) -> Model:
    """Multi-layer LSTM architecture for sequential traffic-volume forecasting."""
    inputs = Input(shape=(sequence_length, num_features), name="telemetry_sequence")
    x = LSTM(
        64,
        return_sequences=True,
        kernel_regularizer=regularizers.l2(l2_reg),
        name="lstm_layer_1",
    )(inputs)
    x = Dropout(dropout_rate, name="lstm_dropout_1")(x)
    x = LSTM(
        32,
        return_sequences=False,
        kernel_regularizer=regularizers.l2(l2_reg),
        name="lstm_layer_2",
    )(x)
    x = Dropout(dropout_rate, name="lstm_dropout_2")(x)
    x = Dense(
        16,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="lstm_dense_head",
    )(x)
    outputs = Dense(1, activation="linear", name="predicted_volume_scaled")(x)

    model = Model(inputs=inputs, outputs=outputs, name="lstm_traffic_forecaster")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=learning_rate),
        loss="mse",
        metrics=["mae"],
    )
    return model


def predict_with_mc_dropout(
    model: Model, X: np.ndarray, n_samples: int = 20
) -> Tuple[np.ndarray, np.ndarray]:
    """Run vectorized Monte Carlo Dropout forward passes for epistemic uncertainty estimation."""
    x_tensor = tf.convert_to_tensor(X, dtype=tf.float32)
    batch_size = tf.shape(x_tensor)[0]
    tiled = tf.repeat(x_tensor, repeats=n_samples, axis=0)
    preds = model(tiled, training=True).numpy().reshape(int(X.shape[0]), n_samples)
    return np.mean(preds, axis=1), np.std(preds, axis=1)
