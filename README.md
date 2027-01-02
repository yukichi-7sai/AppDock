# AppDock.at365

**自分の道具は、自分でつくる。**

AppDockは、よく使うファイルや操作をひとつの場所にまとめて、必要な機能をAppletで追加できるデスクトップアプリです。

- **スペース**で、よく使うフォルダーを開き、画像をプレビューしながらファイルを整理できます。
- **Applet**で、文章を音声で読み上げる「Speak」などの機能を追加できます。MCPサーバーを通じて、AIから読み上げを頼むこともできます。
- **Windowsのジェスチャー**では、キーやマウス、タッチパッドに操作を割り当てられます。たとえば、ブラウザーでマウスの右ボタンを押しながら左に動かすと「戻る」、右に動かすと「進む」といった使い方ができます。

[更新履歴](CHANGELOG.md)

## はじめて使うとき

### macOS（Apple Silicon）

1. `AppDock.at365-<バージョン>-mac-arm64.zip` をダブルクリックして展開します。
2. Finderで **⇧ Shift + ⌘ Command + G** を押し、`~/Applications` と入力してReturnキーを押します。
3. 展開した **`AppDock.at365.app`** を、名前を変えずにこのフォルダーへ移動します。
4. 移動したアプリをダブルクリックして起動します。

> **自動更新を使うには、自分のホーム内の「アプリケーション」に置いてください。**
>
> `~` は自分のホームフォルダーです。`~/Applications` が見つからない場合は、Finderで **⇧ Shift + ⌘ Command + H** を押してホームを開き、`Applications` という名前のフォルダーを作成してください。

Mac版には本体だけが入っています。必要な機能は、起動後に「Applet」からMac対応のAppletを追加してください。

最低OS設定はmacOS 13.0です。macOS 27.3で動作を確認しました。macOS 13実機は未確認で、Intel Macは対象外です。

Mac版はアドホック署名で、Developer ID署名とAppleの公証は行っていません。初回起動がブロックされた場合は、入手元を確認し、[Appleの「Macでアプリを安全に開く」](https://support.apple.com/ja-jp/102445)をご覧ください。

### Windows（x64）

1. .NET 10 Desktop Runtime（x64）をインストールします。
2. `AppDock.at365-starter-<バージョン>.zip` を使いたい場所に展開します。
3. 展開したフォルダーの **`AppDock.at365.exe`** を起動します。

スターターには、Palette、Watch、Frame、Speakの4つのAppletが入っています。

## アップデート

**Mac** では、メニューバーの「AppDock.at365」→「本体の更新」で「GitHub Releases を使用」を選びます。「起動時に更新を確認」をオンにすると、新しい版が見つかったときにお知らせします。更新情報の署名をアプリが検証し、確認画面で更新を選ぶと本体を入れ替えて再起動します。

2.7.1以前のPreview版をお使いの場合は、初回だけ上の手順で通常版を手動で導入してください。Preview版のデータは自動移行されません。

**Windows** では、1.0.0以降はアプリ内から更新できます。`update.json` と `update.zip` は本体の更新用です。

## ソースからビルドする

リポジトリのルートで、OSに合ったコマンドを実行します。

### macOS

Command Line Toolsを用意します。

```bash
bash setup-tools.sh
bash dev.sh install --frozen-lockfile
bash build-local.sh
```

初回ビルド時にローカル用の更新署名鍵が作成されます。自分でビルドしたアプリの更新には、同じ鍵で署名した更新情報を使用してください。公式配布版とは鍵が異なります。

### Windows

.NET 10 SDKを用意します。

```powershell
.\setup-tools.bat
.\build-local.bat
```
