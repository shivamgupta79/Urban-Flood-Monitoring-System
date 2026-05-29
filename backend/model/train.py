import os
import pandas as pd
from xgboost import XGBClassifier
import joblib


FEATURES = ['rain', 'water_level', 'elev', 'drain']


def train():
    base = os.path.dirname(__file__)
    data_path = os.path.join(base, "../data/training_data.csv")
    model_path = os.path.join(base, "model.pkl")

    df = pd.read_csv(data_path)

    # Support both old (rain,elev,drain) and new (rain,water_level,elev,drain) schemas
    if 'water_level' not in df.columns:
        df['water_level'] = 0.0

    X = df[FEATURES]
    y = df['flooded']

    model = XGBClassifier(
        n_estimators=100,
        max_depth=4,
        learning_rate=0.1,
        eval_metric='logloss',
        random_state=42,
    )
    model.fit(X, y)

    joblib.dump(model, model_path)
    print(f"Model trained on {len(df)} samples → saved to {model_path}")
    print(f"Features: {FEATURES}")

    # Quick accuracy check
    preds = model.predict(X)
    acc = (preds == y).mean()
    print(f"Training accuracy: {acc:.1%}")


if __name__ == "__main__":
    train()
