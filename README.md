# app-mirakurun-epgstation

Mirakurun と EPGStation を Docker で動かすためのリポジトリです。
チューナー機器の設定、番組表データ、録画ファイルを指定した保存先へ置けます。

## Node.jsのセキュリティ更新とEPGStation v3への移行

2026年10月21日の脆弱性修正に対応し、両コンテナのNode.jsを24.22.1に固定しています。
EPGStationはNode.js 24に対応する公式の3.0.0-beta2を使用し、イメージのdigestも固定しています。
ベータ版のため、更新前には次の移行手順と動作確認が必要です。

1. 録画・エンコードが実行中でないことを確認し、EPGStationを停止します。
2. DBを `mariadb-dump` で退避し、実際に使用している `config/` と `data/` もバックアップします。録画ファイルは移動・削除しません。
3. `config/enc.js` をこのリポジトリの `epgstation/config/enc.js.template` と見比べます。v3ではES moduleになるため、`require` を `import` に変更します。独自のエンコード設定は残してください。
4. 可能ならバックアップDBを別のDBへ復元し、候補イメージで起動と録画情報の一致を確認します。本番DBへ検証用アプリを重複接続しないでください。
5. `docker compose --env-file .env.local build mirakurun epgstation` の後、録画のない時間に `docker compose --env-file .env.local up -d --no-deps mirakurun epgstation` を実行します。
6. 両コンテナの `node --version`、番組表、予約、録画済み一覧、再生、短時間の録画とエンコードを確認します。

v3は起動時にDBを自動移行します。v2へ戻す場合は、旧イメージへの切り替えに加えて、停止中に更新前のDBと設定を復元してください。
DBサーバー自体は今回の更新で変更する必要はありません。
公式の[移行手順](https://github.com/l3tnun/EPGStation/blob/master/docs/migration-v2-to-v3.md)も参照してください。

## H.265 の録画後エンコード

`scripts/enc-h265.js` を稼働環境の EPGStation 設定ディレクトリに
`enc-h265.js` として配置し、`config.yml` の H.265 モードを有効にします。
ファイル名には `.h265.mp4` を付け、H.264 の `.mp4` と区別します。
TS の表示サイズと縦横比を維持し、`bwdif` のフィールド単位処理、
`libx265`、CRF 26、`veryfast` で約 60 fps の MP4 を作成します。
音声は AAC、字幕は MP4 の `mov_text` とします。

録画ルールは EPGStation のデータベースに保存されます。H.264 と H.265 を
両方自動実行する場合は、各ルールのモード 1 と 2 にそれぞれ設定し、
「エンコード後に元ファイルを削除」を無効にします。既存予約への反映も確認します。
設定変更前は DB と設定を退避し、録画・エンコード中でない時間に EPGStation を
再起動してください。字幕や二重音声は録画の形式によって実際の再生を確認します。

## 使い方

次の手順は新規DBを使う場合です。`.env.local` で保存先とチューナーの設定を済ませてから
認証情報を生成します。既存DBを使う場合は従来の認証情報を引き継ぎます。

通常の DVB 系チューナーを使う場合:

```bash
cp .env.example .env.local
vim .env.local
python3 scripts/init-secrets.py
./scripts/prepare-host.sh
./scripts/init-data-dirs.sh
docker compose --env-file .env.local -f compose.yaml -f compose.hardware.example.yaml up -d
```

PX-W3U4 を使う場合:

```bash
cp .env.example .env.local
vim .env.local
python3 scripts/init-secrets.py
./scripts/prepare-host.sh
./scripts/init-data-dirs.sh
docker compose --env-file .env.local -f compose.yaml -f compose.hardware.pxw3u4.example.yaml up -d --build
```

## 変更する値

`.env.example` は公開用の見本です。実際の値は `.env.local` に書きます。

- `HOST_DATA_DIR`: Mirakurun、EPGStation、データベース設定を置く場所です。
- `RECORDED_DIR`: 録画ファイルを置く場所です。大容量ディスクを指定します。
- `EPG_DB_PASSWORD` と `EPG_DB_ROOT_PASSWORD`: 新規導入時は初期設定スクリプトで生成します。既存DBを接続する場合は保存先と認証情報をそろえます。
- `LEGACY_MIRAKURUN_CONF_DIR`: 旧環境の `server.yml`、`channels.yml`、`tuners.yml` を引き継ぐときだけ指定します。
- `APP_MIRAKURUN_EPGSTATION__...`: 親リポジトリからまとめて設定するときに使います。

## データ

標準の保存先:

- `mirakurun/conf`
- `mirakurun/data`
- `mirakurun/mira_sql`
- `epgstation/config`
- `epgstation/data`
- `epgstation/logs`
- `epgstation/thumbnail`
- `recorded`

既存環境から移す場合は、旧 `/var/docker` 相当のディレクトリを `HOST_DATA_DIR` に指定します。

## チャンネルスキャン

アンテナとチューナーの準備後に実行します。

```bash
./scripts/scan-channels.sh
```

## 補足

- ホスト側の `pcscd` 停止やチューナードライバ導入が必要です。
- PX-W3U4 は `/dev/dvb` ではなく `/dev/px4video0..3` を使います。
- PX-W3U4 の内蔵カードリーダーは使わない前提です。B-CAS または ACAS は外部 USB カードリーダーを使います。
- `channels.yml` と `tuners.yml` は地域と機器に依存します。実運用では自分の環境に合わせて置き換えます。

## 認証情報の安全な初期設定

新規導入では `python3 scripts/init-secrets.py` を実行すると、固有のパスワードを `.env.local` に生成します。値は表示せず、ファイル権限を所有者の読み書きに限定します。`python3 scripts/init-secrets.py --check` で空欄・既知の初期値を検査できます。Compose は `docker compose --env-file .env.local up -d` で起動してください。

既存DBがある場合、初期値の自動変更は拒否します。バックアップ後、DB内の認証情報とアプリの接続設定を整合させて変更してください。環境変数の変更だけでは既存DBのパスワードは変わりません。認証情報をGitやログへ保存しないでください。

## DBの移行と端末固有の設定

既定のDBイメージをMariaDB 11.4系に変更しました。既存の10.5系環境は、バックアップから別の保存先へ復元し、アプリの互換性を確認してから切り替えてください。旧DBの保存先へ予告なく新イメージを接続しないでください。Compose の既定では Mirakurun の 40772 番と EPGStation の 8888・8889 番をホストに公開します。

既存の `.env.local` に `EPG_DB_IMAGE` がなければ起動を拒否します。移行前の既存環境では `mariadb:10.5` を明示して維持し、復元テスト後に `mariadb:11.4` と検証済みの新しい保存先を指定してください。

録画の拡張子を指定する場合は、初回起動前に `.env.local` へ
`EPGSTATION_RECORDED_FILE_EXTENSION=.ts` のように設定します。
既存環境では、保存済みの EPGStation 設定ファイルが引き続き使われます。

ホストごとのデバイス割り当ては `compose.override.yaml` に置くこともできます。
その場合は標準の `docker compose --env-file .env.local ...` で読み込まれます。
