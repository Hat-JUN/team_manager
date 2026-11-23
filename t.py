import matplotlib.pyplot as plt
import numpy as np

# yの範囲を設定（例: -2から2まで）
y = np.linspace(-2, 2, 400)

# 各関数の定義（比例定数 β = 1）
rho = y**3  # 密度変化: ρ(y) = y^3
I_schlieren = 3 * (y**2)  # シュリーレン法: dρ/dy = 3y^2
I_shadowgraph = 6 * y  # シャドウグラフ法: d^2ρ/dy^2 = 6y

# グラフの描画設定
plt.figure(figsize=(8, 6))

# プロット（比較しやすいように元の密度分布も破線で表示）
plt.plot(
    y, rho, label=r'Density: $\rho(y) = y^3$', linestyle='--', color='gray', alpha=0.6
)
plt.plot(
    y, I_schlieren, label=r'Schlieren: $I = 3y^2$', color='blue', linewidth=2
)
plt.plot(
    y, I_shadowgraph, label=r'Shadowgraph: $I = 6y$', color='red', linewidth=2
)

# 原点を通る補助線
plt.axhline(0, color='black', linewidth=0.8)
plt.axvline(0, color='black', linewidth=0.8)

# ラベル・タイトル・凡例の設定
plt.title('Light Intensity Distribution (Problem 2)', fontsize=14)
plt.xlabel('Position $y$', fontsize=12)
plt.ylabel('Intensity $I$ / Density $\\rho$', fontsize=12)
plt.grid(True, linestyle=':', alpha=0.7)
plt.legend(fontsize=11)

# レイアウト調整と保存・表示
plt.tight_layout()
plt.savefig('intensity_distribution.png', dpi=300)
plt.show()