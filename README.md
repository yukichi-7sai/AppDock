# AppDock.at365

**自分の道具は、自分でつくる。**

毎日のちょっとした不便を解消するためにつくってきた道具を、ひとつにまとめました。
使う人が「こんな機能が欲しい」と思ったとき、AIと一緒にその場で作って、すぐに足せる場所を目指しています。

[更新履歴](CHANGELOG.md)

## 起動とビルド（Windows x64）

**起動**　.NET 10 Desktop Runtimeをインストールし、配布ZIPを展開して `AppDock.at365.exe` を起動します。

**ビルド**　.NET 10 SDKを用意し、リポジトリのルートで次のコマンドを実行します。

```powershell
.\setup-tools.bat
.\build-local.bat
```

## ジェスチャー（コアプラグイン）

キーボード・マウス・タッチパッドのジェスチャーに、よく使う操作を割り当てられます。「いつ・どこで」の設定で、同じジェスチャーでもアプリごとに動作を変えられます。

- どのアプリでも共通の操作を使うなら「Windows全体」
- ブラウザーで使うなら「Webブラウザ」
- 特定のアプリだけで使うなら「指定したexe」

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/1d.TriggerWhen.png">
  <img src="screenshots/1.TriggerWhen.png" alt="「いつ・どこで」で、マウスの左移動に割り当てたコマンドの実行条件を選ぶ画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/1.TriggerWhen.png">
  <img src="screenshots/1d.TriggerWhen.png" alt="「いつ・どこで」で、マウスの左移動に割り当てたコマンドの実行条件を選ぶ画面">
</picture>

</details>

### キージェスチャー

単独のキーや、Ctrl・Shiftなどと組み合わせたショートカットにコマンドを割り当てられます。CapsLockの動作を止めたいときは、そのキーに「何もしない」を割り当て、「元のキー入力をブロックする」をオンにします。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/2d.GestureList.png">
  <img src="screenshots/2.GestureList.png" alt="キーボードのキーやショートカットに割り当てたコマンドの一覧">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/2.GestureList.png">
  <img src="screenshots/2d.GestureList.png" alt="キーボードのキーやショートカットに割り当てたコマンドの一覧">
</picture>

</details>

### マウスジェスチャー

右ボタンを押したままマウスを動かし、離すと操作が実行されます。ブラウザーでは、左に動かして「戻る」、右に動かして「進む」といった使い方ができます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/3d.CommandList.png">
  <img src="screenshots/3.CommandList.png" alt="コマンド一覧で、マウスの移動方向ごとに割り当てた操作を確認する画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/3.CommandList.png">
  <img src="screenshots/3d.CommandList.png" alt="コマンド一覧で、マウスの移動方向ごとに割り当てた操作を確認する画面">
</picture>

</details>

### タッチパッドジェスチャー

3本指・4本指のタップやスワイプに対応しています。たとえば、4本指の左右スワイプにブラウザーのタブ切り替えを割り当てられます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/4d.TouchPadGesture.png">
  <img src="screenshots/4.TouchPadGesture.png" alt="タッチパッドのジェスチャーで4本指の右スワイプを選ぶ画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/4.TouchPadGesture.png">
  <img src="screenshots/4d.TouchPadGesture.png" alt="タッチパッドのジェスチャーで4本指の右スワイプを選ぶ画面">
</picture>

</details>

## スペース エクスプローラー（コアプラグイン）

よく使うフォルダーを登録して、AppDockの中でファイルを整理できます。一覧で画像を選ぶと、同じ画面にプレビューが表示されます。

Windowsのエクスプローラーとの間では、コピーと貼り付けやドラッグ＆ドロップでファイルをやり取りできます。「元に戻す」の履歴も共通です。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/5d.SpaceExplorer.png">
  <img src="screenshots/5.SpaceExplorer.png" alt="スペース エクスプローラーのファイル一覧と、選択したファイルのプレビュー">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/5.SpaceExplorer.png">
  <img src="screenshots/5d.SpaceExplorer.png" alt="スペース エクスプローラーのファイル一覧と、選択したファイルのプレビュー">
</picture>

</details>

スペースは、拡張機能でプレビューの種類を増やせる設計です。同梱の画像・動画プレビューや音声試聴は、「拡張機能の管理」で個別に切り替えられます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/6d.SpaceExtensions.png">
  <img src="screenshots/6.SpaceExtensions.png" alt="スペースの「拡張機能の管理」で、画像・動画のプレビューや音声試聴を切り替える画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/6.SpaceExtensions.png">
  <img src="screenshots/6d.SpaceExtensions.png" alt="スペースの「拡張機能の管理」で、画像・動画のプレビューや音声試聴を切り替える画面">
</picture>

</details>

## Applet（外部拡張機能）

必要な機能をApplet（アプレット）としてAppDockに追加できます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/7d.AppletManagements.png">
  <img src="screenshots/7.AppletManagements.png" alt="導入済みのAppletのバージョンと実行状態が並ぶ管理画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/7.AppletManagements.png">
  <img src="screenshots/7d.AppletManagements.png" alt="導入済みのAppletのバージョンと実行状態が並ぶ管理画面">
</picture>

</details>

たとえば「Palette」は、ほかのアプリで文字を入力しているときにも呼び出せるパレットです。登録した定型文やWindowsのクリップボード履歴から文章を選び、そのまま入力欄に貼り付けられます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/8d.Palette.png">
  <img src="screenshots/8.Palette.png" alt="Paletteの動作設定。「クリップボード履歴」の「パレットを使う」がオンになっている">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/8.Palette.png">
  <img src="screenshots/8d.Palette.png" alt="Paletteのクリップボード履歴の設定画面">
</picture>

</details>

## MCPサーバー

MCP対応のAIアプリをAppDockに接続すると、本体やAppletが公開するツールを呼び出せます。たとえば「Speak」の「読み上げツール」は、AIから受け取った文章を合成音声で読み上げます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/9d.Speak.png">
  <img src="screenshots/9.Speak.png" alt="Speakの設定で「読み上げツール」がオンになっている画面">
</picture>
<details>
<summary>別のテーマを見る</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/9.Speak.png">
  <img src="screenshots/9d.Speak.png" alt="Speakの設定で「読み上げツール」がオンになっている画面">
</picture>

</details>
