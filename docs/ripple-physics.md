# 波紋の物理とモデルの選び方

> 対象は振幅が波長に比べて十分小さい線形の波紋だけとする。水滴は初期の小さな凹みとして与える近似で、落下の瞬間のクレーター、水柱、ミルククラウン、しぶきなどの非線形な現象は扱わない。

水面の凹みがどう広がるかは Cauchy–Poisson 問題として知られており、波紋がどのようにして現れるのかを議論したものである。ここでは複雑な形状の間に広がる波紋を表現するための実装方法を考える。

## 1. 波紋の広がり方

### 1.1 波の速さは波長で変わる

$$
\omega^2 = \left( g k + \frac{\sigma k^3}{\rho} \right) \tanh(k H)
$$

- $\omega$：角周波数 [rad/s]
- $k$：波数 [rad/m]。波長 $\lambda$ とは $k = 2\pi / \lambda$
- $g$：重力加速度 [m/s²]。約 9.81
- $\sigma$：表面張力係数 [N/m]。水で約 0.073
- $\rho$：水の密度 [kg/m³]。約 1000
- $H$：水深 [m]

水深が十分に深いと、位相速度は次の波長で最小になる。これより長い波（重力波）は長いほど、短い波（表面張力波）は短いほど速い。

$$
\lambda_{\min} = 2\pi \sqrt{\frac{\sigma}{\rho g}} \approx 1.7\ \mathrm{cm}, \qquad
c_{\min} = \left( \frac{4 g \sigma}{\rho} \right)^{1/4} \approx 23\ \mathrm{cm/s}
$$

### 1.2 位相速度と群速度

$$
c_p = \frac{\omega}{k}, \qquad c_g = \frac{d\omega}{dk}
$$

- $c_p$：位相速度。波形の同じ高さの点が進む速さ [m/s]
- $c_g$：群速度。波の集まりが進む速さ [m/s]

$c_g \neq c_p$ のとき、個々の波は集まりの中を追い越していき、片側で現れて反対側で消えるように見える。

### 1.3 Cauchy–Poisson 問題

振幅 $a$ が波長に比べて十分小さい（$a k \ll 1$）線形の範囲では、各波数の成分が独立に振動する。静止水面に初期形状 $h_0$ を置いて放すと、時刻 $t$ の水面は次のようになる。

$$
h(\mathbf{x}, t) = \frac{1}{(2\pi)^2} \int \hat{h}_0(\mathbf{k}) \cos\big(\omega(k)\, t\big)\, e^{i \mathbf{k} \cdot \mathbf{x}}\, d\mathbf{k}
$$

- $h$：静止水面からの高さ [m]
- $\mathbf{x}$：水平位置 [m]
- $\mathbf{k}$：波数ベクトル [rad/m]。$k = |\mathbf{k}|$
- $\hat{h}_0$：$h_0$ のフーリエ変換

波源からの距離が $r$ の地点では、群速度が $c_g(k) = r / t$ を満たす波数以外は打ち消し合う。ここで、水深が十分に深く表面張力を考慮しない重力波の群速度が

$$
c_g = \frac{1}{2} \sqrt{\frac{g}{k}}
$$

であることから、次の地点にピークが現れることが示されている。

$$
r_n = \frac{g t^2}{8 \pi n} \quad (n = 1, 2, \dots)
$$

- $r_n$：外側から $n$ 番目のピークの位置 [m]

ピークの間隔は外側ほど広く、時間とともに全体が外へ広がり、同じ範囲に入るピークが増える。

## 2. シミュレーションの選択肢

複雑な形状の障害物などを含む水面で、任意の地点、任意の時刻に落とした水滴の波紋をリアルタイムに計算する場合の実装の選択肢を考える。要件は次の 3 つ。

- 壁での反射と回折
- 波長による速さの違いの表現
- 60 fps における 1 フレーム（約 16 ms）に収まる計算量

### 2.1 解析解の応用

線形重ね合わせが成立するため、水滴ごとの 1.3 の解を足し合わせれば任意の時刻の水面が求まる。

一方で、良い境界条件でしか解析解が得られず、障害物をまわりこむような回折を扱うことは困難。

### 2.2 CFD

自由表面の Navier–Stokes 方程式を VOF や SPH などで解くことで、落下の瞬間のクレーターや水柱まで可能。

一方、今回の要件のリアルタイム性を実現することは難しい。

### 2.3 近似手法

水面を高さ場などに単純化し時間ステップごとにモデルとなる方程式を解くことで、障害物を含む任意の形を扱え、リアルタイム性が実現可能。

| 手法 | 位相速度の波長依存 | 安定性 | 特徴 | 出典元 | 出典 |
| --- | --- | --- | --- | --- | --- |
| 波動方程式 | なし | CFL 条件 | 計算量が最小 | — | — |
| 浅水方程式 | なし | CFL 条件 | 水深が波長より十分浅い流れの近似 | — | — |
| iWave | あり（深い水の重力波） | 条件付き安定 | 近傍の重み付き畳み込み | 書籍 | J. Tessendorf, "Interactive Water Surfaces," in *Game Programming Gems 4*, A. Kirmse, Ed. Charles River Media, 2004, pp. 265–274. [link](https://www.gameenginegems.com/gemsdb/article.php?id=289) |
| eWave | あり（任意の $\omega(k)$ を指定可） | $\Delta t$ に制約なし（窓を切る分は近似） | 時間方向の厳密解と N×N の窓での畳み込み | 技術ノート | J. Tessendorf, "eWave: Using an Exponential Solver on the iWave Problem," Technical Note, Clemson University, 2014. [link](https://jerrytessendorf.blogspot.com/2015/03/ewave-using-exponential-solver-on-iwave.html) |
| Wave Particles | なし（粒子は一定速度） | 無条件安定 | 波面を運ぶ粒子と高さ場への描画 | 論文 | C. Yuksel, D. H. House, and J. Keyser, "Wave Particles," *ACM Transactions on Graphics (Proc. SIGGRAPH)*, vol. 26, no. 3, 2007. [doi:10.1145/1276377.1276501](https://doi.org/10.1145/1276377.1276501) |
| Water Surface Wavelets | あり（任意の関係を指定可） | CFL 条件の制約を受けづらい | 広い水面での細かい波の表現。波長と向きの分だけ増えるメモリと計算量 | 論文 | S. Jeschke, T. Skřivan, M. Müller-Fischer, N. Chentanez, M. Macklin, and C. Wojtan, "Water Surface Wavelets," *ACM Transactions on Graphics (Proc. SIGGRAPH)*, vol. 37, no. 4, 2018. [doi:10.1145/3197517.3201336](https://doi.org/10.1145/3197517.3201336) |

## 3. このプロジェクトの方針

障害物での回折や干渉を見せるため、2.3 の近似手法から eWave の畳み込み形を選ぶ。

- 時間方向は厳密に解くので、$\Delta t$ を大きく取れる。
- 波長による速さの違いと減衰は、起動時に作る畳み込みの重みに入るだけなので、$\omega(k)$ を差し替えれば変えられる。

### 3.1 eWave の更新式

状態は高さ $h$ と速度ポテンシャル $\phi$ の 2 つで、1 ステップを次の畳み込みで進める。

$$
h \leftarrow C \otimes h + S \otimes \phi, \qquad
\phi \leftarrow C \otimes \phi - T \otimes h
$$

重み $C, S, T$ は、波数空間での次の値を起動時に逆 FFT し、中心の N×N を切り出して作る。

$$
\tilde{C} = \cos(\omega \Delta t)\, e^{-2 \nu k^2 \Delta t}, \qquad
\tilde{S} = \frac{k}{\omega} \sin(\omega \Delta t)\, e^{-2 \nu k^2 \Delta t}, \qquad
\tilde{T} = \frac{g}{\omega} \sin(\omega \Delta t)\, e^{-2 \nu k^2 \Delta t}
$$

- $\phi$：速度ポテンシャル [m²/s]
- $\otimes$：格子上の畳み込み
- $\Delta t$：1 ステップの時間 [s]
- $\nu$：動粘性係数 [m²/s]。水で約 $1.0 \times 10^{-6}$
- $N$：畳み込みの窓の一辺のセル数

$e^{-2 \nu k^2 \Delta t}$ は粘性による減衰で、短い波ほど早く消える。元の技術ノートにはなく、このプロジェクトで加える。

### 3.2 進め方

1. 小さな窓（5×5 程度）の eWave で、GPU の計算、時間の進め方、表示を通す。
2. 窓を 30×30 程度に広げ、深い水の重力波（$\omega = \sqrt{g k}$）で輪が何重にも広がることを確かめる。
3. 障害物。障害物のマスクを毎ステップ $h$ と $\phi$ に掛ける。eWave と組み合わせた前例が見当たらないので、ここで確かめる。
4. $\omega(k)$ に表面張力の項 $\sigma k^3 / \rho$ を加える。
5. 粘性による減衰を加える。

検証は、周期境界で窓を格子全体にすると 1.3 の FFT 厳密解と一致することを基本にし、詳細は各段階で決める。
