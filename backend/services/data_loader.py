import pandas as pd
import os

def load_training_data():
    path = os.path.join(os.path.dirname(__file__), "../data/training_data.csv")
    return pd.read_csv(path)
