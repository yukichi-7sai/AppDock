# AppDock 更新履歴

公開日は日本時間です。各バージョンのリンクから、その時点のソースコードを確認できます。配布を終了した版も、当時のリリースノートを掲載しています。

## [v2.10.0](https://github.com/yukichi-7sai/AppDock/tree/v2.10.0)　2027-01-02

### Appletを見つけやすくしました

- 「システム管理 → 拡張機能 → Applet」の下に「導入済み」と「未インストール」を並べ、件数を表示します。初めて開いたときに導入済みが0件なら「未インストール」が開きます。
- 件数が「—」のときは、一覧の「更新を確認」を押してください。Applet画面ではF5キーでも更新を確認できます。候補を選ぶと詳細とインストール操作が表示されます。
- 「追加」にGitHubのフォルダーURLを貼り付けられるようになりました。たとえばSpeakには `https://github.com/yukichi-7sai/Applets/tree/main/speak` を指定できます。アクセス制限（HTTP 429）を受けた場合は、配布元から分かる範囲で再試行できる時刻を案内します。

### Macでの導入と更新

Apple Silicon向けです。通常版2.8.1からは「AppDock.at365 → 本体の更新」で「GitHub Releases を使用」を選び、「更新を確認…」を実行してください。

初めて使う場合は `AppDock.at365-2.10.0-mac-arm64.zip` を展開し、`AppDock.at365.app` をホームの `~/Applications` に移動してください。Mac対応のAppletは起動後に追加できます。`AppDock.at365-mac-arm64.json` は自動更新用です。

最低OS設定はmacOS 13.0で、実機確認はmacOS 27.3です。Developer ID署名とAppleの公証は行っていません。起動がブロックされた場合は入手元を確認し、[Appleの案内](https://support.apple.com/ja-jp/102445)を参照してください。

### Windowsでの導入と更新

Windows x64と.NET 10 Desktop Runtime（x64）が必要です。既存の1.0.0以降の本体はアプリ内から更新できます。初めて使う場合は `AppDock.at365-starter-2.10.0.zip` を展開し、`AppDock.at365.exe` を起動してください。Palette、Watch、Frame、Speakを同梱しています。`update.json` と `update.zip` は本体の更新用です。

## [v2.8.1](https://github.com/yukichi-7sai/AppDock/tree/v2.8.1)　2027-01-02

### Mac版を追加しました

Apple Silicon向けの本体をWindows版と同じReleaseから配布します。Macでは必要なAppletを導入後に追加できます。Mac対応のNode.js Appletが対象です。Windows専用の機能やAppletは利用できません。

#### Macでの導入と更新

- `AppDock.at365-2.8.1-mac-arm64.zip` を展開して `AppDock.at365.app` をホームの `~/Applications` に移動します。Mac版にスターターはありません。
- 最低OS設定はmacOS 13.0です。本体と更新プログラムの両方に適用しました。実機で確認したのはmacOS 27.3です。macOS 13実機は未確認で、Intel Macは対象外です。
- アドホック署名のため、ダウンロード後に起動がブロックされることがあります。Developer ID署名とAppleの公証は行っていません。入手元を確認し、[Appleの安全な起動の案内](https://support.apple.com/ja-jp/102445)を参照してください。
- 通常版2.8.0からは「AppDock.at365 → 本体の更新」で「GitHub Releases を使用」を選び、「更新を確認…」を実行します。起動時の自動確認も選べます。更新情報の署名を検証し、利用者の承認後に更新して再起動します。`AppDock.at365-mac-arm64.json` は更新用です。
- 2.7.1以前のPreview版からは手動導入してください。通常版の保存先は `~/Library/Application Support/at365/AppDock` です。Previewのデータは自動移行しません。

#### Windowsでの導入と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。初めて使う場合は `AppDock.at365-starter-2.8.1.zip` を展開し、`AppDock.at365.exe` を起動してください。Palette、Watch、Frame、Speakを同梱しています。1.0.0以降はアプリ内から更新できます。`update.json` と `update.zip` はWindows本体の更新用です。

## [v1.15.1](https://github.com/yukichi-7sai/AppDock/tree/v1.15.1)　2026-12-31

### 変更点

- スペースの「音声生成」でテキストファイルを朗読し、1つのWAVに保存できます。改行と空行の間隔を別々に設定でき、生成済みの音声を使って間隔を変えたコピーも保存できます。
- 長い行は指定した文字数に合わせて句読点などで自動分割します。「分割プレビュー」で区切りと生成回数を確認でき、朗読が途中で止まっても保存済みの区間の続きから再開できます。
- 文章・画像・音声の「ジョブの実行方法」を種類ごとに設定できます。登録順、サーバーごと、接続ごと、並行の4方式です。初期設定では文章と画像はサーバーごとに、音声は原稿の途中でモデルが切り替わらないよう登録順に1件ずつ生成します。
- 入力設定の同期がタイムアウトしたときにジェスチャーを自動復旧し、復旧の開始と成功を情報ログに記録します。
- Electronを45.8.3に更新しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。初めて使う場合は `AppDock.at365-starter-1.15.1.zip` を展開し、`AppDock.at365.exe` を起動してください。AppDock 1.0.0 以降はアプリ内から更新できます。`update.zip` は本体の更新用で、`update.json` は版・サイズ・SHA-256 の照合に使います。

Windowsの隔離環境で起動、更新確認、再起動、模擬サーバーでの生成を確認しました。実際の同時実行数はサーバーによって異なります。実行時依存の監査では指摘はありませんでした。ビルド用の間接依存には中程度3件、低1件の指摘が残っています。

### English

- Turn a text file into a single WAV in Space. Set separate pauses for line breaks and blank lines, then save another copy with different pauses without regenerating the audio.
- Split long lines at punctuation using a configurable character limit. Preview the segments and request count before generating, and resume an interrupted reading from the next unsaved segment.
- Choose how text, image and speech jobs run independently. Options include registration order, one at a time per server, one at a time per connection, and concurrent generation. Text and images default to one job per server. Speech defaults to registration order to avoid switching models during a reading.
- Gestures recover automatically after an input settings synchronization timeout. The log records when recovery starts and succeeds.
- Updated Electron to 45.8.3.

Requires Windows x64 and the .NET 10 Desktop Runtime (x64). For a first install, extract the starter ZIP and run `AppDock.at365.exe`. AppDock 1.0.0 and later support in-app updates. The other two assets provide the app update and its verification metadata.

We tested startup, update checks, restart and generation with local test servers on Windows. Actual concurrency depends on your server. The runtime audit reported no findings. Three moderate and one low finding remain in build dependencies.

## [v1.11.1](https://github.com/yukichi-7sai/AppDock/tree/v1.11.1)　2026-12-21

### 変更点

- スペースの拡張パネルをピン留めできます。ピンを外すと、ツールバーにポインターを合わせたときにパネルが重なって開き、一覧やプレビューを広く使えます。
- フォルダーを開いたときに先頭のファイルを選ぶか、一覧の余白をクリックしたときに選択をどう扱うかを設定できます。
- 文章生成が出力上限で止まったときも、途中まで受け取った本文を保存し、上限に達したことを通知します。
- 文章生成の追加パラメーターと自動プロンプトをサーバーごとに設定できます。
- Electron を 45.8.2、i18next を 27.2.12 に更新しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。初めて使う場合は `AppDock.at365-starter-1.11.1.zip` を展開し、`AppDock.at365.exe` を起動してください。AppDock 1.0.0 以降はアプリ内から更新できます。`update.zip` は本体の更新用で、`update.json` は版・サイズ・SHA-256 の照合に使います。

Windows の隔離環境で起動、更新確認、再起動と終了を確認しました。ビルド用の間接依存 [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) に既知の指摘が1件残ります。実行時依存の監査では指摘はありませんでした。

### English

- Pin the Space extension panel or unpin it to show it on hover and give the file list and preview more room.
- Choose how Space selects files when opening a folder or clicking empty space.
- Space saves partial text and reports when generation reaches the output limit.
- Configure extra request parameters and automatic prompts for each text generation server.
- Updated Electron to 45.8.2 and i18next to 27.2.12.

Requires Windows x64 and the .NET 10 Desktop Runtime (x64). For a first install, extract the starter ZIP and run `AppDock.at365.exe`. AppDock 1.0.0 and later support in-app updates. The other two assets provide the app update and its verification metadata.

We tested startup, update checks, restart and exit in an isolated Windows environment. One known glob advisory remains in the build tools. The runtime dependency audit reported no findings.

## [v1.7.1](https://github.com/yukichi-7sai/AppDock/tree/v1.7.1)　2026-12-16

### 変更点

- スペースの文章・画像・音声生成パネルで、終了したジョブの右端にあるゴミ箱から履歴を削除できます。確認後、ジョブセンターからも履歴が消えます。保存したファイルは残ります。
- 書類と左矢印のボタンで生成条件を入力欄に戻せます。生成を中止するには四角い停止ボタンを使います。未保存の結果がある場合や取得を再開できる場合は、ゴミ箱を表示しません。
- LM Studio などでツール呼び出しの一覧が空のとき、正常に生成された文章を受け取れず、保存できない問題を修正しました。
- コードの色分けとビルドに使うパッケージを更新し、ビルドツールが使う semver を修正版に揃えました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。初めて使う場合は `AppDock.at365-starter-1.7.1.zip` を展開し、`AppDock.at365.exe` を起動してください。AppDock 1.0.0 以降はアプリ内から更新できます。`update.zip` は本体の更新用で、`update.json` は版・サイズ・SHA-256 の照合に使います。

Windows の隔離環境で、生成履歴の削除とファイルの保持、文章の保存、コードの色分け、本体の更新と復旧、スターターの起動を確認しました。

### English

- Remove finished jobs from the Space text, image and audio panels. Confirming removal also clears the entry from the job center. Saved files stay in place.
- Use the document with a left arrow to load settings into the form and the square button to stop generation. The trash button stays hidden while results are unsaved or retrieval can resume.
- Fixed saving text from LM Studio and other servers that return an empty list of tool calls.
- Updated syntax highlighting and build dependencies, including a patched version of semver.

Requires Windows x64 and the .NET 10 Desktop Runtime (x64). For a first install, extract the starter ZIP and run `AppDock.at365.exe`. AppDock 1.0.0 and later support in-app updates. The other two assets are for updating the app and verifying the download.

## [v1.6.1](https://github.com/yukichi-7sai/AppDock/tree/v1.6.1)　2026-12-14

### 変更点

- スペースのコードプレビューで「折り返し表示」を選ぶと、長い行を枠の幅に合わせて読めます。閲覧中も編集中も切り替えられ、元のファイルや編集中の下書きに改行は入りません。
- 初期状態は横スクロールです。折り返しの設定は端末ごとに保存され、別のファイルを開いたときや再起動後も引き継がれます。Markdownプレビュー内のコードは対象外です。
- MCP接続とアプリのビルドに使うライブラリを更新しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。初めて使う場合は `AppDock.at365-starter-1.6.1.zip` を展開し、`AppDock.at365.exe` を起動してください。AppDock 1.0.0 以降はアプリ内から更新できます。`update.zip` は本体の更新用で、`update.json` は版・サイズ・SHA-256 の照合に使います。

Windowsの隔離環境で、コードの折り返しと編集、再起動後の設定保持、本体の更新と復旧、スターターの起動を確認しました。

### English

- Turn on line wrapping in the Space code preview to read or edit long lines without changing the file or draft. Wrapping is off by default. Your choice applies across files on this device and persists after restart. Code blocks in Markdown previews are unaffected.
- Updated dependencies used for MCP connections and app builds.

Requires Windows x64 and the .NET 10 Desktop Runtime (x64). For a first install, extract the starter ZIP and run `AppDock.at365.exe`. AppDock 1.0.0 and later support in-app updates. The other two assets are for updating the app and verifying the download.

## [v1.5.3](https://github.com/yukichi-7sai/AppDock/tree/v1.5.3)　2026-12-12

### 変更点

- 設定画面の幅をドラッグしている間は画面内だけで描画し、幅の保存はドラッグ終了時に行います。設定の編集や画面サイズ変更で重複していた処理も減らしました。
- Spaceで閉じたフォルダーの一覧を保持し続けないようにしました。ファイル監視の補助処理と通知、Windowsの自動ロック判定で不要な繰り返し処理を減らしました。Appletの長時間タイマーが誤って短い間隔で動く問題も修正しました。
- 音声生成に Irodori-TTS-Server v5 のプリセットを追加しました。従来の v4 プリセットも引き続き選べます。
- アプリの更新が完了したあとに残った空の退避フォルダーを、警告を出さずに整理します。
- Electron を 45.7.0、i18next を 27.2.11 に更新しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。AppDock 1.0.0 以降はアプリ内で更新できます。初めて使う場合は `AppDock.at365-starter-1.5.3.zip` を展開し、`AppDock.at365.exe` を起動してください。`update.zip` は既存環境の本体更新用で、`update.json` はその版・サイズ・SHA-256 の照合に使います。起動できない旧版では、復旧に必要な更新記録や退避フォルダーを削除せずに保管してください。

Windowsの隔離環境で、Electron更新後の自動テストとポータブル起動を確認しました。

### English

- Settings saves pane width at the end of a drag and avoids duplicate work when editing or resizing. Space drops unused folder listings, and background file checks, notifications and Windows auto-lock do less redundant work. Long Applet timers no longer fire at short intervals.
- Added an Irodori-TTS-Server v5 speech preset without removing v4. Empty backup folders from completed updates are cleaned up without warnings.
- Updated Electron to 45.7.0 and i18next to 27.2.11.

Requires Windows x64 and the .NET 10 Desktop Runtime (x64). Update from AppDock 1.0.0 or later in the app. For a first install, extract the starter ZIP and run `AppDock.at365.exe`. The other two assets are for app updates and integrity checks.

## [v1.4.25](https://github.com/yukichi-7sai/AppDock/tree/v1.4.25)　2026-12-10

### 変更点

- AppDockやAppletの更新が完了していても、更新前の退避コピーが変わると「変更前の配置が計画と一致しません。」と表示され、起動できなくなる問題を修正しました。更新先のファイルがすべて正しい場合は、退避コピーを残して起動します。更新先の内容を確認できない場合は、引き続き復旧を優先します。
- 更新後の一時ファイルが使用中でも、更新先を確認できれば起動します。次の起動時に削除を再試行し、完了するまで新しい更新を保留します。
- 更新ファイルの受信が120秒間途切れたときの案内を改善しました。ダウンロード全体の所要時間に上限はありません。
- Webアカウントのバックグラウンド処理用ウィンドウが、タスクバーや Alt+Tab に表示される問題を修正しました。
- Retro Fantasy と Retro Quest で、ドロップダウンの文字と矢印を上下中央に揃えました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。起動できる AppDock 1.0.0 以降はアプリ内で更新できます。旧版で復旧画面から進めない場合は、更新記録や退避フォルダーを削除せずに保管してください。

| 配布物 | 使い方 |
| --- | --- |
| `AppDock.at365-starter-1.4.25.zip` | 初めて使う場合はこれを展開し、`AppDock.at365.exe` を起動してください。Palette 1.1.0、Watch 1.0.3、Frame・Speak 1.0.1を同梱しています。 |
| `update.zip` | 既存のAppDockがダウンロードする本体更新ファイルです。 |
| `update.json` | 更新ファイルの版・サイズ・SHA-256を照合するための情報です。 |

隔離したWindows環境で、旧版での起動エラーの再現、修正版での起動とWatchの同じ版の再適用、本体の更新と再起動を確認しました。

### English

- AppDock can now start after a completed host or Applet update when only the backup has changed. It checks all updated files and keeps the changed backup. If a file is locked during cleanup, AppDock retries cleanup on the next launch and pauses further updates until cleanup succeeds.
- The download message now explains the 120-second wait for incoming data. There is no overall download time limit.
- Background windows for web accounts stay out of the taskbar and Alt+Tab. Dropdown text and arrows are vertically centered in both Retro themes.

AppDock requires Windows x64 and the .NET 10 Desktop Runtime (x64). If AppDock 1.0.0 or later opens, update in the app. If recovery blocks startup on an older version, keep the update records and backups. For a first install, extract the starter ZIP and run `AppDock.at365.exe`. It includes Palette 1.1.0, Watch 1.0.3, Frame 1.0.1 and Speak 1.0.1.

## [v1.4.21](https://github.com/yukichi-7sai/AppDock/tree/v1.4.21)　2026-12-09

### 変更点

- 「設定 → 表示 → テーマ」に、青いグラデーションの **Retro Fantasy** と、黒地に白い二重枠の **Retro Quest** が加わりました。標準テーマも同じ場所で選べます。
- 自作テーマのJSONと同名のCSSを `configs/themes/` に置き、AppDockを再起動すると、本体の背景・枠・ボタンなどを変更できます。同梱テーマを編集する場合は、JSONとCSSを同じ新しい名前でコピーしてください。更新後も自作用のファイルが残ります。リボン・タイトルバー・ステータスバーには、それぞれ個別の配色を指定できます。
- 選択中のコマンドや一覧の補助文字を読みやすくしました。設定や検索結果から、キー・マウス・タッチパッドの割り当てを開くときに出ていた接続エラーも修正しました。
- 「設定 → 画像生成」に、生成先と生成条件の登録、プロンプトを使った試行の案内を追加しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。AppDock 1.0.0以降はアプリ内の更新画面から更新できます。

| 配布物 | 使い方 |
| --- | --- |
| `AppDock.at365-starter-1.4.21.zip` | 初めて使う場合はこれを展開し、`AppDock.at365.exe` を起動してください。Palette 1.1.0、Watch 1.0.3、Frame・Speak 1.0.1を同梱しています。 |
| `update.zip` | 既存のAppDockがダウンロードする本体更新ファイルです。 |
| `update.json` | 更新ファイルの版・サイズ・SHA-256を照合するための情報です。 |

Windowsの隔離環境で、テーマの切り替え、個別配色、再起動後の復元、更新時の自作テーマの保持を確認しました。

### English

- Choose **Retro Fantasy** or **Retro Quest** under **Settings → Display → Theme**. To customize a theme, put a CSS file next to its JSON file in `configs/themes/`, give both files the same base name, and restart AppDock. To keep edits to a bundled theme across updates, copy both files under a new name first. The ribbon, title bar and status bar can each use a separate palette.
- Selected commands and secondary text in lists are easier to read. Opening key, mouse or touchpad assignments from settings or search results no longer shows a connection error. Image generation settings now explain where to configure generation and try a prompt.

AppDock requires Windows x64 and the .NET 10 Desktop Runtime (x64). Existing users on 1.0.0 or later can update in the app. For a first install, extract the starter ZIP and run `AppDock.at365.exe`. It includes Palette 1.1.0, Watch 1.0.3, Frame 1.0.1 and Speak 1.0.1.

## [v1.3.2](https://github.com/yukichi-7sai/AppDock/tree/v1.3.2)　2026-12-08

### 変更点

- 「設定 → 一般 → 基本動作」で、起動時の表示を「ウィンドウを表示」「タスクバーに最小化」「トレイに収納」から選べます。
- 本体ウィンドウを閉じたときの動作は、「タスクバーに最小化」「トレイに収納」「AppDockを終了」から別に選べます。以前のトレイ収納の設定と割り当て済みコマンドは引き続き使えます。
- 通知の読み上げ設定に、生成AIの稼働状態と次回起動時の設定を反映します。案内から必要な設定を開けるようにし、画面を移動したときの接続エラーも修正しました。
- 開発用に固定している pnpm を 12.25.1 に更新しました。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。AppDock 1.0.0 以降から本体の更新画面で更新できます。スターターには Palette 1.1.0 と Speak・Watch・Frame 1.0.1 が入っています。Applet は個別にも更新できます。

| 配布物 | 用途 |
| --- | --- |
| `AppDock.at365-starter-1.3.2.zip` | 初めて使う場合。展開して `AppDock.at365.exe` を起動します。 |
| `update.zip` | 既存の AppDock が取得する本体更新ファイルです。 |
| `update.json` | 更新ファイルの版、サイズ、SHA-256 を照合するための更新情報です。 |

AppDock の再起動や本体更新後は、作業中だったページを開いてウィンドウを表示します。通知の読み上げには有効な生成AIの音声設定が必要です。検証では従来の設定の引き継ぎ、ウィンドウの各動作、通知設定からの移動、本体・Applet の更新、更新中断からの復旧、スターターの隔離起動を確認しました。

---

### English

- In **Settings → General → Basic behavior**, choose whether AppDock shows its window, minimizes to the taskbar, or starts in the system tray. Closing the window has its own setting for minimizing to the taskbar, hiding in the system tray, or quitting AppDock. Existing tray preferences and assigned commands still work.
- Notification speech settings now reflect the current state of Generative AI and whether it will be enabled after restart. Messages link to the relevant settings, and navigating to them no longer causes a connection error.
- The development toolchain now pins pnpm 12.25.1.

AppDock requires Windows x64 and the .NET 10 Desktop Runtime (x64). AppDock 1.0.0 and later can update from the in-app update screen. New users can extract the starter ZIP and launch `AppDock.at365.exe`. The starter includes Palette 1.1.0 and Speak, Watch, and Frame 1.0.1. Applets can also be updated individually.

## [v1.1.0](https://github.com/yukichi-7sai/AppDock/tree/v1.1.0)　2026-12-07

### 変更点

- 本体に英語の表示言語を追加しました。設定の「表示」→「外観」→「表示言語」から English を選ぶと、設定・コマンド・スペース・通知・更新画面などの固定文言が英語に切り替わります。既定の表示言語は日本語のままです。
- Paletteにも英語辞書を追加しました。Speak、Watch、Frameの既存英語辞書も、操作内容に合わせて表現を見直しました。
- スターターの同梱版は Palette 1.1.0、Speak・Watch・Frame 1.0.1 です。

### Windowsでの起動と更新

Windows x64 と .NET 10 Desktop Runtime（x64）が必要です。既存のAppDock 1.0.0から更新できます。設定、登録済みのコマンドやデータは維持されます。

| 配布物 | 用途 |
| --- | --- |
| `AppDock.at365-starter-1.1.0.zip` | 初めて使う場合。展開して `AppDock.at365.exe` を起動します。 |
| `update.zip` | 本体の更新ファイル。既存のAppDockでは更新画面から利用できます。 |
| `update.json` | 更新情報。更新ファイルの版・サイズ・SHA-256を照合するために使います。 |

Appletは個別に更新できます。最低対応本体版と導入方法は各Appletの配布先を参照してください。利用者が登録した名前・本文・外部コンテンツ、Windows標準ダイアログ、独自の翻訳辞書を持たないAppletの文言は、自動翻訳されません。

検証では本体の日本語・英語辞書のキーと補間値の一致、言語の即時切替、英語でのコマンド検索、再起動後の言語保持、および関連回帰を確認しました。

---

### English

- Added an English language pack for AppDock. In Settings, open **Display → Appearance → Display language** and select **English**. Japanese remains the default.
- Added an English pack for Palette and refined the existing English translations in Speak, Watch, and Frame. The starter includes Palette 1.1.0 and Speak, Watch, and Frame 1.0.1.
- Requires Windows x64 and the .NET 10 Desktop Runtime (x64). Existing AppDock 1.0.0 installations can update without resetting settings or user data.

New users can extract the starter ZIP and launch `AppDock.at365.exe`. Existing users can use AppDock's update screen; `update.zip` contains the host update, and `update.json` supplies the version, size, and SHA-256 for verification. Applets can be updated individually.

User-provided text, external content, Windows dialogs, and Applets without their own translation packs are not automatically translated. Verification covers full dictionary key and placeholder parity, live language switching, English command search, saved language after restart, and the related regression tests.

## [v1.0.0](https://github.com/yukichi-7sai/AppDock/tree/v1.0.0)　2026-12-07

**自分の道具は、自分でつくる。**

ちょっとした不便を解消するためにフリーソフトを探す。以前はそれで済んだことも、今は配布元や安全性を確かめてからでないと、気軽には入れられません。だったら、毎日使う道具は、自分でつくろう。AppDockは、その発想から生まれました。

最初のリリースには、以前から自作し、日々使ってきた小さなツールをまとめました。いずれは、使う人自身が欲しい機能をAIと一緒にその場で作って、すぐに足せるようにしたい。自分の道具を、自分の使い方に合わせて育てていける場所を目指しています。

### この版でできること

- キー・マウス・タッチパッドのジェスチャーによく使う操作を割り当てられます。「いつ・どこで」で、Windows全体で使う操作とアプリごとの操作を選べます。
- スペース エクスプローラーによく使うフォルダーを登録して、ファイルの整理やプレビューができます。
- スターターには4つのAppletを同梱しています。Speakは文章の読み上げ、Paletteは定型文とクリップボード履歴、Watchはデスクトップの時計と日付、Frameは壁紙のスライドショーを担当します。各Appletも1.0.0です。

### Windowsでの起動と更新

Windows x64と.NET 10 Desktop Runtime（x64）が必要です。初めて使う方は `AppDock.at365-starter-1.0.0.zip` を展開し、`AppDock.at365.exe` を起動してください。タッチパッドジェスチャーは3本指・4本指の操作に対応したタッチパッドで使えます。

以降の更新はAppDockの更新画面から行えます。`update.json` は版と配布物の照合に使う更新情報、`update.zip` は本体の更新ファイルです。Appletは個別に更新できます。
