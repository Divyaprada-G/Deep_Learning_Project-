import tensorflow as tf
from tensorflow.keras import Model, regularizers
from tensorflow.keras.layers import Dense, Dropout, Input


def build_dnn_classifier(
    num_features: int = 4,
    num_classes: int = 4,
    dropout_rate: float = 0.2,
    l2_reg: float = 1e-4,
    learning_rate: float = 1e-3,
) -> Model:
    """Multilayer Dense Neural Network for 4-class congestion classification."""
    inputs = Input(shape=(num_features,), name="traffic_state_features")
    x = Dense(
        64,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="dnn_dense_1",
    )(inputs)
    x = Dropout(dropout_rate, name="dnn_dropout_1")(x)
    x = Dense(
        32,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="dnn_dense_2",
    )(x)
    x = Dropout(dropout_rate, name="dnn_dropout_2")(x)
    x = Dense(
        16,
        activation="relu",
        kernel_regularizer=regularizers.l2(l2_reg),
        name="dnn_dense_3",
    )(x)
    outputs = Dense(num_classes, activation="softmax", name="congestion_probs")(x)

    model = Model(inputs=inputs, outputs=outputs, name="dnn_congestion_classifier")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=learning_rate),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )
    return model
