# eWave の更新式

eWave は、線形の水面波を「波数ごとの 2×2 の線形常微分方程式」とみなし、1 ステップぶんを時間方向に厳密に解いてから、実空間の畳み込みに直して格子上で計算する方法である。ここでは表面張力と粘性による減衰を含めた形で導出する。

元になった技術ノート：J. Tessendorf, "eWave: Using an Exponential Solver on the iWave Problem," Technical Note, Clemson University, 2014. 表面張力と減衰はこのプロジェクトで加える。

## 1. 非圧縮 Navier–Stokes 方程式から水面の方程式へ

### 1.1 非圧縮 Navier-Stokes 方程式

水深 $H$ の水を考え、静止水面を $z = 0$、水面の高さを $z = h(\mathbf{x}, t)$ とする。水の運動は非圧縮の Navier–Stokes 方程式に従う。

$$
\nabla \cdot \mathbf{u} = 0, \qquad
\frac{\partial \mathbf{u}}{\partial t} + (\mathbf{u} \cdot \nabla) \mathbf{u}
= -\frac{1}{\rho} \nabla p + \nu \nabla^2 \mathbf{u} - g\, \hat{\mathbf{z}}
$$

- $\mathbf{u}$：流速 [m/s]
- $p$：圧力 [Pa]
- $\nu$：動粘性係数 [m²/s]
- $\mathbf{x}$：水平位置 [m]
- $\hat{\mathbf{z}}$：鉛直上向きの単位ベクトル

### 1.2 粘性なし・渦なし

粘性は 3 で減衰として別に入れることにし、ここでは $\nu = 0$ とする。静止した水から始まる波は渦を持たないので、流速を速度ポテンシャル $\Phi$ の勾配 $\mathbf{u} = \nabla \Phi$ で表せる。

- 連続の式は Laplace 方程式になる。

$$
\nabla^2 \Phi = 0
$$

- 運動方程式は、$(\mathbf{u} \cdot \nabla)\mathbf{u} = \nabla (|\nabla \Phi|^2 / 2)$ を使って積分でき、Bernoulli の式になる。

$$
\frac{\partial \Phi}{\partial t} + \frac{1}{2} |\nabla \Phi|^2 + \frac{p}{\rho} + g z = 0
$$

### 1.3 境界条件

- 水底（$z = -H$）：水が底を通り抜けない。$\partial \Phi / \partial z = 0$
- 水面（$z = h$）、運動学的条件：水面は水と一緒に動く。

$$
\frac{\partial h}{\partial t} + \nabla_H \Phi \cdot \nabla_H h = \frac{\partial \Phi}{\partial z}
$$

- 水面（$z = h$）、力学的条件：水面直下の圧力は、大気圧（0 とする）から表面張力の分だけずれる。

$$
p = -\sigma\, \nabla_H \cdot \frac{\nabla_H h}{\sqrt{1 + |\nabla_H h|^2}}
$$

- $\nabla_H$：水平方向の勾配
- $\sigma$：表面張力係数 [N/m]

### 1.4 線形化

振幅 $a$ が波長 $\lambda = 2\pi / k$ に比べて十分小さい（$a k \ll 1$）と仮定する。$a k$ は水面の傾きの大きさで、波紋の高さが波長に比べて十分低く、水面の傾きが緩いという仮定である。

この仮定のもとで、次の 2 つの近似を行う。

- 2 次の項 $\nabla_H \Phi \cdot \nabla_H h$ と $|\nabla \Phi|^2 / 2$ が、それぞれ $\partial_t h$ と $\partial_t \Phi$の $a k$ 倍程度であることから、無視する。
- $\Phi(h) \approx \Phi(0) + h\, \partial_z \Phi(0)$ の 2 項目は 1 項目の $a k$ 倍で無視できるため、水面での条件を $z = h$ ではなく $z = 0$ とみなす。

ここでの $k$ は、現れる中で最も短い波長のもので、波源の大きさで決まる。

水面での値を $\phi(\mathbf{x}, t) = \Phi(\mathbf{x}, 0, t)$ と書くと、

$$
\frac{\partial h}{\partial t} = \left. \frac{\partial \Phi}{\partial z} \right|_{z=0}, \qquad
\frac{\partial \phi}{\partial t} = -g h + \frac{\sigma}{\rho} \nabla_H^2 h
$$

2 式目は Bernoulli の式に $z = 0$ と力学的条件を代入したものである。

### 1.5 波数空間で深さ方向を解く

まず 1.2 の Laplace 方程式と水底の条件を使い、水の内部について $\Phi$ を解く。

水平方向にフーリエ変換する（$\tilde{\ }$ で表す）と、$\partial_x^2 + \partial_y^2 \to -k^2$ なので、Laplace 方程式は $\partial_z^2 \tilde{\Phi} = k^2 \tilde{\Phi}$ になる。一般解は $\cosh\big(k(z+H)\big)$ と $\sinh\big(k(z+H)\big)$ の和で、水底の条件から $\sinh$ の項が消え、$z = 0$ で $\tilde{\phi}$ になるように係数を決めると

$$
\tilde{\Phi}(\mathbf{k}, z, t) = \tilde{\phi}(\mathbf{k}, t)\, \frac{\cosh\big(k (z + H)\big)}{\cosh(k H)}
$$

で、$z = 0$ での傾きは $\partial_z \tilde{\Phi} = k \tanh(k H)\, \tilde{\phi}$ となる。これを 1.4 に入れると、水面の高さ $h$ と水面での速度ポテンシャル $\phi$ だけの、波数ごとに閉じた 2 式になる。

$$
\frac{\partial \tilde{h}}{\partial t} = \kappa(k)\, \tilde{\phi}, \qquad
\frac{\partial \tilde{\phi}}{\partial t} = -\gamma(k)\, \tilde{h}
$$

- $\kappa(k) = k \tanh(k H)$：運動学的条件から。水深が十分深いと $\kappa = k$
- $\gamma(k) = g + \sigma k^2 / \rho$：力学的条件から。第 2 項が表面張力
- $\phi$：水面での速度ポテンシャル [m²/s]

2 式を合わせると、各波数の成分が角周波数 $\omega(k)$ で単振動する式が得られる。

$$
\frac{\partial^2 \tilde{h}}{\partial t^2} = -\omega(k)^2\, \tilde{h}, \qquad
\omega(k)^2 = \kappa(k)\, \gamma(k) = \left( g k + \frac{\sigma k^3}{\rho} \right) \tanh(k H)
$$

## 2. 1 ステップ更新の厳密解

状態を $W = (\tilde{h}, \tilde{\phi})^\top$ とまとめると、

$$
\frac{d W}{d t} = M W, \qquad
M = \begin{pmatrix} 0 & \kappa \\ -\gamma & 0 \end{pmatrix}
$$

$M$ は時間によらないので、$dW/dt = MW$ を繰り返し微分すると $d^n W / dt^n = M^n W$ となる。これを $W(t + \Delta t)$ の $t$ まわりのテイラー展開に入れると、

$$
W(t + \Delta t)
= \sum_{n=0}^{\infty} \frac{\Delta t^n}{n!} \frac{d^n W}{d t^n}(t)
= \sum_{n=0}^{\infty} \frac{(M \Delta t)^n}{n!}\, W(t)
= e^{M \Delta t}\, W(t)
$$

となり、これは $W$ の時間発展を表している。また係数行列 $e^{M \Delta t}$ は次のように書き下せる。

$$
e^{M \Delta t}
= \begin{pmatrix}
\cos(\omega \Delta t) & \dfrac{\kappa}{\omega} \sin(\omega \Delta t) \\[2mm]
-\dfrac{\gamma}{\omega} \sin(\omega \Delta t) & \cos(\omega \Delta t)
\end{pmatrix}
$$

## 3. 粘性による減衰

ここまでは粘性を考慮せずに進めてきたが、粘性を加えても、水深が十分深ければ、ほぼすべての領域でこれまでの議論が成り立つ。渦なしの流れでは $\nu \nabla^2 \mathbf{u} = \nu \nabla (\nabla^2 \Phi) = 0$ となり、粘性項が消えるからである。

粘性を考慮する必要があるのは水面付近だけである。水面では接線方向の応力がゼロでなければならず、渦なしの流れだけではこれを満たせないので、水面直下に渦の薄い層ができる。層の厚さは $\sqrt{2\nu/\omega}$ 程度で、水では 10 Hz の波で約 0.2 mm と波長よりずっと薄い。

波の周期に比べて粘性による減衰が十分遅い（$\nu k^2 \ll \omega$）とすると、この層の効果は 1.4 の 2 式に項を 1 つずつ足す形で入る [1]。

$$
\frac{\partial h}{\partial t} = \left. \frac{\partial \Phi}{\partial z} \right|_{z=0} + 2\nu \nabla_H^2 h, \qquad
\frac{\partial \phi}{\partial t} = -g h + \frac{\sigma}{\rho} \nabla_H^2 h + 2\nu \nabla_H^2 \phi
$$

- $\nu$：動粘性係数 [m²/s]。水で約 $1.0 \times 10^{-6}$

1 式目の項は、渦の層の鉛直速度である。波数空間では $2\nu\nabla_H^2 \to -2\nu k^2$ なので、2 の式は $dW/dt = (M - 2\nu k^2 I) W$ になる。$I$ と $M$ は掛け算の順序を入れ替えられるので、1 ステップの解は $e^{-2\nu k^2 \Delta t} e^{M \Delta t}$ となる。つまり、$h$ と $\phi$ の両方に同じ減衰を掛ければよい。

$$
D(k) = e^{-2 \nu k^2 \Delta t}
$$

これは短い波ほど早く消えることを示す。

[1] F. Dias, A. I. Dyachenko, and V. E. Zakharov, "Theory of weakly damped free-surface flows: A new formulation based on potential flow solutions," *Physics Letters A*, vol. 372, no. 8, pp. 1297–1302, 2008. [arXiv:0704.3352](https://arxiv.org/abs/0704.3352)

## 4. 波数空間での更新式

以上をまとめると、1 ステップは各波数で次のようになる。

$$
\tilde{h} \leftarrow \tilde{C}\, \tilde{h} + \tilde{S}\, \tilde{\phi}, \qquad
\tilde{\phi} \leftarrow \tilde{C}\, \tilde{\phi} - \tilde{T}\, \tilde{h}
$$

$$
\tilde{C} = D \cos(\omega \Delta t), \qquad
\tilde{S} = D\, \frac{\kappa}{\omega} \sin(\omega \Delta t), \qquad
\tilde{T} = D\, \frac{\gamma}{\omega} \sin(\omega \Delta t)
$$

表面張力を入れると $\omega$ だけでなく $\gamma$ も変わるので、$\tilde{T}$ の係数も変わる点に注意する。

$k = 0$ では $\omega = 0$ でゼロ割りになるので、極限値を使う。

$$
\tilde{C}(0) = 1, \qquad \tilde{S}(0) = 0, \qquad \tilde{T}(0) = g \Delta t
$$

$\tilde{C}(0) = 1$、$\tilde{S}(0) = 0$ なので、$h$ の総和（$k = 0$ 成分）は保存される。

## 5. 実空間の畳み込みへ

波数空間での積は実空間での畳み込みなので、更新式は次のようになる。

$$
h \leftarrow C \otimes h + S \otimes \phi, \qquad
\phi \leftarrow C \otimes \phi - T \otimes h
$$

- $\otimes$：格子上の畳み込み
- $C, S, T$：畳み込みの重み。$\tilde{C}, \tilde{S}, \tilde{T}$ の逆フーリエ変換

$C, S, T$ は $\Delta t$ と $g, \sigma, \rho, \nu, H$ だけで決まり時間によらないので、計算を始める前に作成する。

## 6. シミュレーションの手順

1. 大きさ $L_x \times L_y$ の領域に、$n_x \times n_y$ セルの実空間の格子を準備する。
2. $\tilde{C}, \tilde{S}, \tilde{T}$ を、$n_x \times n_y$ 以上の 2 のべき乗 $n'_x \times n'_y$ の大きさの波数空間の格子で計算する。
3. $\tilde{C}, \tilde{S}, \tilde{T}$ を逆フーリエ変換し、$C, S, T$ を求める。
4. $C, S, T$ を、計算コストの観点から原点を中心とする $N \times N$ の窓に切り出す。
5. 実空間の各格子点で $h(t), \phi(t)$ から $h(t+\Delta t), \phi(t+\Delta t)$ を繰り返し計算し、時間発展させる。

- $L_x, L_y$：領域の大きさ [m]
- $n_x, n_y$：セル数。セルの大きさは $\Delta x = L_x / n_x = L_y / n_y$
- $N$：窓の一辺のセル数（奇数）

## 7. 近似になるところ

- 窓の打ち切り：窓を切るとその外の重みを捨てるので近似になり、長い波ほど誤差が出やすい。技術ノートでは iWave の 13×13 に対し、30×30 以上を目安としている。
- 境界：周期境界は添字を折り返すだけでよい。外周の反射壁は、格子の外を壁で鏡写しにした値で埋める。
- 障害物：マスクを毎ステップ $h$ と $\phi$ に掛ける。eWave と組み合わせた前例が見当たらないので、実装して確かめる。
- 安定性：窓を切らなければ各波数の振幅は増えない（$D \le 1$）。窓を切った場合の保証はないので、実装で確かめる。
