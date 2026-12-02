import numpy as np
import tensorflow as tf
from tensorflow.keras import Model, regularizers
from tensorflow.keras.layers import Dense, Dropout, Input


def build_traffic_autoencoder(
    num_features: int = 4,
    dropout_rate: float = 0.1,
    l2_reg: float = 1e-4,
    learning_rate: float = 1e-3,
) -> Model:
    """Symmetric Encoder-Decoder Autoencoder for traffic anomaly detection."""
    inputs = Input(shape=(num_features,), name="normal_traffic_input")

    # Encoder
    x = Dense(
        16,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="encoder_dense_1",
    )(inputs)
    x = Dropout(dropout_rate, name="encoder_dropout")(x)
    x = Dense(
        8,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="encoder_dense_2",
    )(x)
    latent = Dense(
        2,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="latent_bottleneck",
    )(x)

    # Decoder
    x = Dense(
        8,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="decoder_dense_1",
    )(latent)
    x = Dense(
        16,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="decoder_dense_2",
    )(x)
    reconstructed = Dense(num_features, activation="linear", name="reconstructed_output")(x)

    model = Model(inputs=inputs, outputs=reconstructed, name="traffic_autoencoder")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=learning_rate),
        loss="mse",
        metrics=["mae"],
    )
    return model


def compute_reconstruction_errors(model: Model, X: np.ndarray) -> np.ndarray:
    reconstructed = model.predict(X, verbose=0)
    return np.mean(np.square(X - reconstructed), axis=1)
