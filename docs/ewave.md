# eWave の更新式

eWave は、線形の水面波を「波数ごとの 2×2 の線形常微分方程式」とみなし、1 ステップぶんを時間方向に厳密に解く方法である。ここでは表面張力と粘性による減衰を含めた形で導出する。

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

## 5. シミュレーションの手順

1. 大きさ $L_x \times L_y$ の領域に、$n_x \times n_y$ セルの実空間の格子を準備する。$n_x, n_y$ は 2 のべき乗とする。
2. $\tilde{C}, \tilde{S}, \tilde{T}$ を、$n_x \times n_y$ の波数空間の格子で計算する。
3. 次の計算を繰り返し、$h(t), \phi(t)$ から $h(t+\Delta t), \phi(t+\Delta t)$ を求める。
   1. $h, \phi$ をフーリエ変換し、4 の更新式で 1 ステップ進める。
   2. 逆フーリエ変換し、障害物の近くを 6 の方法で置き換える。
   3. $h, \phi$ に外周の減衰 $E$ を掛ける。

- $L_x, L_y$：領域の大きさ [m]
- $n_x, n_y$：セル数。セルの大きさは $\Delta x = L_x / n_x = L_y / n_y$

フーリエ変換は格子が周期的に繰り返すことを前提とするので、そのままでは外周から出た波が反対側から入ってくる。波がそのまま外へ出ていくように見せるため、外周に沿った層で $h$ と $\phi$ を少しずつ弱める。

$$
E = e^{-\beta q^2 \Delta t}
$$

- $\beta$：外周での減衰率 [1/s]。10 とする
- $q$：層の中での位置。層の内側の縁で 0、外周で 1。層より内側では $q = 0$ で、$E = 1$

層の内側の縁から滑らかに強めるのは、減衰が急に変わると、そこで波が反射するからである。

また、波長が数セルしかない波は格子では正しく表せず、障害物の縁から生まれて細かい縞として残る。そこで、$\tilde{C}, \tilde{S}, \tilde{T}$ に次の $F$ を掛けて弱める。

$$
F = e^{-\alpha (k \Delta x / \pi)^6 \Delta t}
$$

- $\alpha$：波長が 2 セルの波の減衰率 [1/s]。500 とする

1/60 秒の 1 ステップで、波長 2 セルの波は 0.0002 倍、4 セルの波は 0.88 倍になる。10 セル以上の波は 0.999 倍以上で、ほとんど変わらない。これは物理的な減衰ではなく、計算上の処理である。

$\tilde{C}, \tilde{S}, \tilde{T}$ は $\Delta t$、$\Delta x$、格子の大きさと $g, \sigma, \rho, \nu, H$ だけで決まり時間によらないので、計算を始める前に作成する。

## 6. 障害物での反射

障害物の側面は垂直で水底まで届くとし、縁で水が側面を通り抜けないとする。

$$
\frac{\partial \phi}{\partial n} = 0, \qquad \frac{\partial h}{\partial n} = 0
$$

- $n$：障害物の縁に垂直な方向

フーリエ変換による更新は障害物を考慮しないので、波が障害物を通り抜ける。そこで、水面を障害物の近くと遠くの 2 つに分ける。式は線形なので、別々に進めて足し合わせてよい。

$$
\begin{pmatrix} h \\ \phi \end{pmatrix}
= w \begin{pmatrix} h \\ \phi \end{pmatrix}
+ (1 - w) \begin{pmatrix} h \\ \phi \end{pmatrix}
$$

- $w$：近くの波として進める割合。障害物の近くで 1、遠くで 0

遠くの波はフーリエ変換で進める。近くの波は、隣り合う水のセルどうしの差だけを使う更新で進めるので、障害物を通り抜けずに縁で反射する。

障害物の形は、各セルから縁までの距離で与える。単位はセル数で、障害物の内側では負とする。距離だけを使うので、どのような形の障害物でも同じ方法で扱える。

### 6.1 障害物を考慮した更新

4 の $\tilde{C}, \tilde{S}, \tilde{T}$ は波数 $k$ だけの関数で、$k^2$ は実空間での $-\nabla_H^2$ に対応する。そこで、$\tilde{C}, \tilde{S}, \tilde{T}$ を $-\nabla_H^2$ の多項式で近似すると、隣のセルとの差だけで同じ更新を計算できる。

$$
\tilde{C} \approx \sum_{j=0}^{J} c_j\, T_j(X), \qquad
X = \frac{L}{4} - 1, \qquad
(L h)_i = \frac{1}{V_i} \sum_{m} A_{im} (h_i - h_m)
$$

- $L$：$-\Delta x^2 \nabla_H^2$ の差分
- $m$：セル $i$ の上下左右のセル
- $A_{im}$：セル $i$ と $m$ の境のうち、水がつながっている割合。障害物のセルとの間では 0
- $V_i$：セル $i$ の中の水の割合。計算が発散しないように、$\sum_m A_{im} / 4$ 以上にする
- $T_j$：$j$ 次のチェビシェフ多項式。$T_{j+1} = 2 X T_j - T_{j-1}$ で順に求める
- $c_j$：係数。$\tilde{S}, \tilde{T}$ も同様に求める
- $J$：次数。$\Delta x = 4.7$ mm で 16 とし、$\Delta x^{-1.3}$ に比例して増やす。小さいセルほど、波が 1 ステップで多くのセルを進むためである

障害物のセルとの間で $A_{im} = 0$ とすることが、縁での条件にあたる。波が障害物のセルを経由しないので、薄い障害物でも通り抜けない。

縁が通るセルでは、$A_{im}$ と $V_i$ を縁までの距離から求める。斜めや丸い縁を階段状のセルで表すと、段ごとに波が散らばり、縁の近くで細かく揺れるためである。$V_i$ が 0.2 以下のセルは障害物として扱う。

差分では短い波の速さがずれるので、$L$ の固有値 $\lambda$ と波数の対応を $k^2 = \lambda (1 + \lambda / 16) / \Delta x^2$ として補正する。

### 6.2 1 ステップの流れ

1. 水面を $w$ で近くの波と遠くの波に分ける。$w$ は、縁から 3 セルまでは 1、14 セルより遠くでは 0 とし、間は滑らかにつなぐ。障害物に囲まれた水では、縁からの距離によらず 1 とする。
2. 遠くの波をフーリエ変換で、近くの波を 6.1 の多項式で進め、足し合わせる。障害物の内側と、障害物に囲まれた水では、遠くの波を足さない。
3. 縁から 6 セルまでの $h, \phi$ を少しずつ弱める。減衰率は縁で 2 /s とし、6 セル離れたところで 0 になるように直線的に下げる。

1 と 2 により、障害物に囲まれた水とその外側の間では、波がまったく行き来しない。

1 と 3 のセル数は $\Delta x = 4.7$ mm での値で、セルの大きさを変えても実際の長さが変わらないようにする。

3 は、障害物に囲まれた水がいつまでも揺れ続けるのを抑えるために、このプロジェクトで加えるものである。

### 6.3 障害物の近くに落とす水滴

水滴の凹みは、障害物がなければガウシアンである。障害物の近くでは、障害物の陰で凹みが急に途切れると、そこから細かい波が立つ。そこで、半径が半分のガウシアンを、6.1 の $L$ を使って元の半径まで拡散させる。

$$
h \leftarrow h - \alpha L h
$$

- $\alpha$：1 回に拡散させる量。ガウシアンの半径の 2 乗は、1 回ごとに $4 \alpha$ だけ増える（長さの単位はセル数）

凹みは障害物を通り抜けず、障害物の端では滑らかに回り込む。

### 6.4 障害物の置き換え

計算の途中で障害物を置き換えても、$h, \phi$ はそのまま残す。新しい障害物の内側の値は、次のステップで 0 になる。

## 7. 畳み込み形を使わない理由

波数空間での積は実空間での畳み込みなので、更新式は次のようにも書ける。

$$
h \leftarrow C \otimes h + S \otimes \phi, \qquad
\phi \leftarrow C \otimes \phi - T \otimes h
$$

- $\otimes$：格子上の畳み込み
- $C, S, T$：畳み込みの重み。$\tilde{C}, \tilde{S}, \tilde{T}$ の逆フーリエ変換

技術ノートでは、$C, S, T$ を原点を中心とする $N \times N$ の窓に切り出して使い、$N$ は 30 以上を目安としている。周期境界以外も扱えることが利点だが、次の理由からこのプロジェクトでは使わない。

- 波が外へ出ていく外周は、5 の減衰層で扱える。
- 窓を切ると、振幅が増え続ける波数が現れることがある。表面張力を含めた水の値で $N = 31$、$\Delta t = 1/60$ 秒、$\Delta x = 2.3$ mm とすると、20 秒後の波の高さは最初の凹みの約 8 倍になった。
- CPU では $N = 31$ の畳み込みよりフーリエ変換のほうが速い。

## 8. 成り立つ範囲と近似

- 時間方向：厳密なので、$\Delta t$ の大きさは結果に影響しない。
- 安定性：$D \le 1$ なので、各波数の振幅は増え続けない。
- 空間方向：波長が $2 \Delta x$ より短い波は表せない。
- 外周：減衰層で消しきれない波がわずかに残る。
- 障害物：計算の途中で置き換えられるが、障害物の動きが立てる波は扱わない。
- 障害物の近くでの水の量：$\tilde{S}$ の多項式近似が $k = 0$ で厳密に 0 にならないので、$h$ の総和は完全には保存されない。障害物に囲まれた水では平均の高さがゆっくり上下するが、波の形への影響は小さい。
- 薄い障害物：障害物に囲まれていない水では、遠くの波がわずかに障害物を通り抜ける。厚さ 3 セルの長い壁では、約 2% が向こう側に届いた。太さが 1 セル以下の障害物では、囲まれた水からも波が漏れることがある。
- 多項式の次数：$J$ は $\Delta t = 1/60$ 秒、$\Delta x = 4.7$ mm と 2.3 mm で確認した値で、$\Delta t$ を大きく、または $\Delta x$ をさらに小さくするときは見直す。
- 障害物での反射：平らな縁では、反射した波の強さは理論値とほぼ等しく、波形の誤差は 15〜20% である。斜めの縁では誤差がやや大きくなる。
