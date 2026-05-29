def calculate_score(risk, elevation, drain):
    score = 100 * (0.4*(1-risk) + 0.3*(1-elevation) + 0.3*(drain))
    return round(score, 2)