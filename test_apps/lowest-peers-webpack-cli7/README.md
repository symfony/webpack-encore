# Testing app: lowest-peers-webpack-cli7

Pins `webpack-cli@7.0.0` and `webpack-dev-server@5.1.0` exactly (plus core Babel peer deps), with `webpack@5.101.0`, the lowest version accepted by `webpack-cli@7.0.0`. Confirms that Encore works with webpack-cli 7, and that `encore dev-server` works with webpack-dev-server 5.

## Installation

```shell
$ (cd ../..; pnpm pack --out webpack-encore.tgz)
$ pnpm install --ignore-workspace --frozen-lockfile
$ pnpm add --ignore-workspace --save-dev ../../webpack-encore.tgz
```

## Usage

```
$ pnpm run encore dev
$ pnpm run encore production
$ pnpm run encore dev-server
```
