# Editor support

[← Back to the README](../README.md)

Your editor can suggest the attributes of `<frame-seq>` and `<frame-seq-player>` as you type, with their allowed values and descriptions. How to turn this on depends on the editor, and on whether you installed the package or copied a file.



## VS Code

VS Code needs a setting. Open your project as a folder and add this to `.vscode/settings.json`, creating it if necessary:

```json
{
  "html.customData": ["./node_modules/frame-seq/dist/frame-seq.html-data.json"]
}
```

If you copied a file from [`dist`](../dist) instead, copy [`frame-seq.html-data.json`](../dist/frame-seq.html-data.json) into your project too, and use its path. The path starts from the folder you opened:

```json
{
  "html.customData": ["./js/frame-seq.html-data.json"]
}
```

This works in HTML files. If nothing changes, run **Developer: Reload Window** from the Command Palette.



## JetBrains editors

WebStorm and other JetBrains editors with JavaScript support find the suggestions by themselves once the package is installed.

If you copied a file from [`dist`](../dist) instead, copy [`web-types.json`](../dist/web-types.json) into your project too, and add its path to your project's `package.json`:

```json
{
  "web-types": "./js/web-types.json"
}
```



## Other tools

The package includes a [custom elements manifest](https://github.com/webcomponents/custom-elements-manifest), `dist/custom-elements.json`, for other editors, extensions and tools that support it.
