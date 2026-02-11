下面这份是把 Monaco Editor 的**公开 API 能力与常见玩法**按「模块 → 能力点 → 上手示例/要点」梳理成一目了然的速查表。你可以把它当作选型与实现清单，用到哪个功能就去哪一节拎出来用。

---

# 1）核心命名空间与对象

* `monaco.editor`

  * **创建编辑器 / Diff 编辑器**：`editor.create(dom, options)`、`editor.createDiffEditor(dom, options)`。([microsoft.github.io][1])
  * **模型（文档）**：`editor.createModel(value, language?, uri?)`；模型承载文本、语言、标记（错误/告警）、装饰等。([microsoft.github.io][2])
  * **标记（诊断）**：`editor.setModelMarkers(model, owner, markers)` 设置错误/告警并显示在行号与 Problems 区。([microsoft.github.io][3])
* `monaco.languages`

  * **语言特性 Provider**（补全/悬浮/跳转/重命名/格式化/折叠/语义高亮/内联补全等），详见第 4 节。如 `CompletionItemProvider`、`HoverProvider`、`DefinitionProvider`、`CodeActionProvider`、`InlineCompletionsProvider` 等。([microsoft.github.io][4])
* **基础类型**

  * `Range`、`Position`、`Selection`、`Uri` 等在编辑操作与 Provider 中频繁使用（类型定义见 Typedoc 索引页）。([microsoft.github.io][5])

---

# 2）IStandaloneCodeEditor（单实例编辑器）常用 API

> 获取：`const editor = monaco.editor.create(...);`

* **布局 / 重绘**

  * `layout(dimension?, postponeRendering?)` 容器尺寸变化时调用。([microsoft.github.io][6])
* **内容读写**

  * `getModel()` / `setModel(model)`；通过模型管理文本更稳妥（支持多文档、语法、标记等）。([microsoft.github.io][2])
* **编辑操作**

  * `executeEdits(source, edits)`、`pushUndoStop()`、`getValue()` / `setValue()`
* **滚动与定位**

  * `revealLineInCenter`、`revealRange`、`setPosition`、`getPosition`
* **装饰 / 诊断**

  * `deltaDecorations(oldDecorations, newDecorations)` 行/区块高亮、行内样式徽标等（结合第 5 节的 Decorations/Widgets）。
  * 诊断通过 `editor.setModelMarkers`（在命名空间上）设置。([microsoft.github.io][3])
* **命令与动作**

  * `addAction({ id, label, keybindings, run })` 自定义命令/菜单；`addCommand(keybinding, handler)`（存在但多用 `addAction`）。
* **事件**

  * `onDidChangeModelContent`、`onDidChangeCursorPosition`、`onDidBlurEditorText` 等。
* **视图区管理**

  * `changeViewZones(callback)` + `IViewZone` 可在文本之间“插空”渲染自定义区域（例如内联表单/结果面板）。([microsoft.github.io][7])
* **视图鼠标命中**

  * 鼠标命中目标（如 view zone）可通过 `IMouseTarget*` 类型获知位置信息。([microsoft.github.io][8])

---

# 3）模型（ITextModel）相关

* **创建与复用**：`monaco.editor.createModel(text, language, uri)`；切换文档用 `editor.setModel(model)`，可避免销毁编辑器实例造成的状态丢失。([microsoft.github.io][2])
* **事件**：`onDidChangeContent`、`onDidChangeLanguage`、`onWillDispose`。
* **标记（Markers）**：`monaco.editor.setModelMarkers(model, 'owner', IMarkerData[])`；常用于 Lint/编译报错显示。注意切换模型后需针对**当前模型**重新设置标记。([microsoft.github.io][3])

---

# 4）语言能力（`monaco.languages` Providers）

> 通过注册各种 Provider，把“编辑器”变成“IDE”。常见注册函数：`monaco.languages.registerXYZProvider(languageId, provider)`。

* **补全**：`CompletionItemProvider`（`provideCompletionItems`/`resolveCompletionItem`）。支持异步、延迟补全详情加载。([microsoft.github.io][4])
* **悬浮提示**：`HoverProvider` 返回 `Hover`（支持 Markdown 内容、可指定 range）。([microsoft.github.io][9])
* **定义/引用/高亮**：`DefinitionProvider`、`ReferenceProvider`、`DocumentHighlightProvider`
* **文档/符号**：`DocumentSymbolProvider`（侧边大纲）、`WorkspaceSymbolProvider`
* **重命名**：`RenameProvider`
* **格式化**：`DocumentFormattingEditProvider`、`DocumentRangeFormattingEditProvider`
* **代码操作**：`CodeActionProvider`（如 quick fix、import 修复）
* **链接/颜色/折叠**：`LinkProvider`、`ColorProvider`、`FoldingRangeProvider`
* **语义高亮**：`DocumentSemanticTokensProvider` / `DocumentRangeSemanticTokensProvider`
* **内联提示**：`InlayHintsProvider`（参数名、类型提示气泡）
* **内联补全（Ghost Text）**：`InlineCompletionsProvider`（见第 6 节），配合编辑器 `inlineSuggest` 选项控制显示策略。([microsoft.github.io][10])
* **CodeLens**：`CodeLensProvider`（行上方显“可执行动作/引用数”）

> 上述接口/类型定义均可在官方 Typedoc 索引页检索。([microsoft.github.io][5])

---

# 5）装饰、部件与可视扩展

* **Decorations（装饰）**：用 `deltaDecorations` 为文本区间添加样式（行高亮、下划线、gutter 图标等）。装饰的“换行/扩展行为”可调（许多开发者关心它随回车是否扩展到新行）。([Stack Overflow][11])
* **View Zones（视图区）**：插入水平区域把文本“顶下去”，适合展示执行结果、诊断摘要、diff 内联块等。通过 `changeViewZones(cb)` 和 `IViewZone` 使用。([microsoft.github.io][7])
* **Widgets（小部件）**

  * 内容部件（content widget）：跟随某个 position/Range，嵌在文本流中。
  * 覆盖部件（overlay widget）：叠加在编辑器之上（右上角按钮、工具条）。
* **Markers（标记）**：见第 3 节 `setModelMarkers`，用于错误/告警、波浪线与边栏红点。([microsoft.github.io][3])

---

# 6）内联补全（Ghost Text）与“类 Copilot”玩法

* **两部分组成**

  1. **提供候选**：实现 `languages.InlineCompletionsProvider`，在 `provideInlineCompletions` 里按当前上下文返回建议文本。
  2. **显示策略**：编辑器选项 `inlineSuggest: IInlineSuggestOptions` 可配置触发与显示模式（`prefix|subword|subwordSmart`）。([microsoft.github.io][10])
* **交互细节**：与传统补全面板协同时的隐藏/接受逻辑有官方 issue 讨论，可参考处理边界体验。([GitHub][12])
* **实践路线**：

  * 轻量：在前端调你自己的补全 API → 返回 ghost text。
  * 进阶：结合 `CodeActionProvider`/`Quick Fix` 做“接受片段并插入必要 import”。
  * 协作：接入 Yjs/Liveblocks 做**多人协同 + 内联提示**（示例教程）。([Liveblocks][13])
  * 自定义语言 + 补全 + 高亮的端到端范例（思路/代码组织）。([Checkly][14])

---

# 7）Diff 编辑器

* **创建**：`monaco.editor.createDiffEditor(dom, options)`
* **设置文本**：`diffEditor.setModel({ original, modified })`（两个 `ITextModel`）。
* **玩法**：只读原文、允许改动新文；在“审阅模式”里叠加 `CodeLens` / `Hover` 提示说明变更原因。

（Diff API 细节同样在 Typedoc 索引页，可按需检索。([microsoft.github.io][5])）

---

# 8）主题、样式与 UI 选项

* **主题**：`monaco.editor.defineTheme(name, data)` + `setTheme(name)`；也可用内置 `vs`, `vs-dark`, `hc-black`。
* **字体/最小地图/折行等**：在 `IStandaloneEditorConstructionOptions` 里设置，如 `fontLigatures`, `wordWrap`, `minimap`, `renderWhitespace` 等。
* **把编辑器字体应用到 DOM**：`editor.applyFontInfo(target)`。([microsoft.github.io][7])
* **内联补全 UI**：见 `IInlineSuggestOptions`。([microsoft.github.io][15])

---

# 9）键盘绑定、命令与菜单

* **动作（Action）**：`editor.addAction({ id, label, keybindings, precondition, contextMenuGroupId, contextMenuOrder, run })`
* **命令（Command）**：`editor.addCommand(keybinding, handler, context)`
* **触发内置命令**：`editor.trigger(source, commandId, payload)`（例如触发格式化、显示补全等）。

---

# 10）工作线程与大文件

* **Web Worker**：`monaco.editor.createWebWorker({ moduleId, label, host, createData })` 让重活在 worker 中跑（语义分析、Lint、索引等），避免主线程卡顿。
* **增量与虚拟化**：搭配 View Zones/装饰的惰性计算 + 按需标记更新，处理海量文件更顺滑。

---

# 11）鼠标/光标命中、拖拽与交互

* **命中对象**：`IMouseTarget*`（如 `IMouseTargetViewZone`），可得出点击位置、列、命中类型等，用来实现“点号浮出工具条/内联表单/选择器”。([microsoft.github.io][8])
* **拖拽**：结合自定义装饰 + 鼠标事件可实现 block 拖动、断点拖放等交互。

---

# 12）常见集成套路（玩法清单）

* **IDE 级补全**：`CompletionItemProvider` + `HoverProvider` + `Definition/Reference` + `CodeActionProvider` + `setModelMarkers`（联动后端 LSP/自研分析）。([microsoft.github.io][4])
* **“类 Copilot”**：`InlineCompletionsProvider` + `IInlineSuggestOptions`（ghost text），可叠加补全面板与按键接受策略。([microsoft.github.io][10])
* **代码审阅**：Diff 编辑器 + View Zones（内联评论区）+ Decorations（变更高亮）。
* **测试/运行结果内联**：执行后在命中行下方插入 `ViewZone` 展示结果表格/图表。([microsoft.github.io][16])
* **诊断面板**：服务端 Lint → `setModelMarkers` → 工具栏 `addAction` 跳转修复。([microsoft.github.io][3])
* **多人协同**：Yjs/Liveblocks 同步文本与游标、选区、装饰。([Liveblocks][13])
* **自定义语言**：Monarch 词法 + Providers（补全/悬浮/折叠/格式化），参考实战文章。([Checkly][14])
* **框架集成要点**（Vue/React）

  * 正确引用类型与实例：`IStandaloneCodeEditor`、`IStandaloneDiffEditor`（StackOverflow 里有 TS 正确引入示例）。([Stack Overflow][17])
  * React 中 markers、装饰的生命周期与模型切换（markers 需对**当前模型**设置）。([GitHub][18])

---

# 13）易错与最佳实践

1. **模型切换后标记丢失**：记得对新 `model` 再调用 `setModelMarkers`。([Stack Overflow][19])
2. **装饰随回车扩张**：装饰选项/范围设定不当会“向下扩展”，需要合理设置 range 与 stickiness（参考相关讨论）。([Stack Overflow][11])
3. **内联补全与列表补全的交互**：必要时关注官方 issue 中的隐藏/接受逻辑，保证一致体验。([GitHub][12])
4. **容器尺寸变化**：外层面板切换/分栏拖动后调用 `editor.layout()`。([microsoft.github.io][6])

---

# 14）FileBrowser 定制化工具类

> 目录：`src/renderer/src/utils/monacoToolkit.js`。FileBrowser 在 `onEditorMounted` 时会自动 `register`，在组件卸载时 `release`。

* **`monacoBridge`**（单例）
  * `waitForReady({ timeout })` / `onReady(cb)`：统一等候编辑器就绪。
  * `updateOptions(options)`、`ensureTheme(themeId)`、`layout()`：包装常见实例方法，未就绪时自动排队。
  * `setValue(value, { preserveViewState })`、`getValue()`：便捷读写文档内容。
  * `revealRange(range, { at, highlight })`、`setSelection(range)`：滚动定位与选区控制。
  * `registerCommand(...)`、`addAction(...)`、`trigger(...)`：外部注册快捷键/动作。
  * `setMarkers(markers, owner)` / `clearMarkers(owner)`：集中管理模型诊断。
* **`createDecorationManager(namespace)`**：返回装饰管理器，自动维护 `deltaDecorations` 返回的 id。
* **`createMarkerManager(owner)`**：针对 owner 封装标记写入，适配 AI 分析/任务流水线。
* **`createCommandRegistry()`**：帮助统一回收 `addAction` 返回的 disposable。
* **`getMonacoRange(rangeLike)`**：把 `{ startLineNumber, ... }` 结构转换为 `monaco.Range`。

示例：

```ts
import { monacoBridge, createDecorationManager, createMarkerManager } from '@/utils/monacoToolkit'

monacoBridge.waitForReady().then(() => {
  monacoBridge.updateOptions({ fontSize: 15, wordWrap: 'bounded' })
  monacoBridge.revealRange({ startLineNumber: 120, startColumn: 1, endLineNumber: 125, endColumn: 1 })
})

const searchHighlights = createDecorationManager('filebrowser.search')
searchHighlights.apply([
  {
    range: { startLineNumber: 8, startColumn: 1, endLineNumber: 8, endColumn: 40 },
    options: { inlineClassName: 'monaco-search-highlight' }
  }
])

const analysisMarkers = createMarkerManager('analysis.pipeline')
monacoBridge.waitForReady().then(({ monaco }) => {
  analysisMarkers.set([
    {
      startLineNumber: 18,
      startColumn: 5,
      endLineNumber: 18,
      endColumn: 25,
      message: 'AI 建议：检查异常处理',
      severity: monaco.MarkerSeverity.Warning
    }
  ])
})
```

## 迷你示例（思路级）

```ts
// 1) 创建
const editor = monaco.editor.create(container, {
  value: 'function hello() {}',
  language: 'javascript',
  inlineSuggest: { mode: 'subwordSmart' } // Ghost Text 策略
});

// 2) 标记（诊断）
monaco.editor.setModelMarkers(editor.getModel()!, 'lint', [
  { message: 'Unused function', severity: monaco.MarkerSeverity.Warning, startLineNumber:1, startColumn:10, endLineNumber:1, endColumn:15 }
]);

// 3) 悬浮 & 补全
monaco.languages.registerHoverProvider('javascript', {
  provideHover(model, position) {
    return { contents: [{ value: '**Hello Tip**\n\nThis is hover.' }] };
  }
});

monaco.languages.registerCompletionItemProvider('javascript', {
  provideCompletionItems(model, position) {
    return { suggestions: [{ label: 'log', kind: monaco.languages.CompletionItemKind.Snippet, insertText: 'console.log($1)$0', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet }] };
  }
});

// 4) 内联补全（Ghost Text）
monaco.languages.registerInlineCompletionsProvider('javascript', {
  provideInlineCompletions(model, position, ctx, token) {
    return {
      items: [{ insertText: ' // ghost suggestion', range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }]
    };
  }
});
```

---

如果你愿意，我可以把这份清单“落到代码”，为你的现有 Monaco 封装（Vue3 + Vuetify 的那套）补上：**Ghost Text 内联补全、ViewZone 结果面板、Markers 诊断联动、Action 快捷键**的最小可用实现骨架。

[1]: https://microsoft.github.io/monaco-editor/typedoc/functions/editor.create.html?utm_source=chatgpt.com "create | Monaco Editor API"
[2]: https://microsoft.github.io/monaco-editor/typedoc/functions/editor.createModel.html?utm_source=chatgpt.com "createModel | Monaco Editor API"
[3]: https://microsoft.github.io/monaco-editor/typedoc/functions/editor.setModelMarkers.html?utm_source=chatgpt.com "setModelMarkers | Monaco Editor API"
[4]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/languages.CompletionItemProvider.html?utm_source=chatgpt.com "CompletionItemProvider | Monaco Editor API"
[5]: https://microsoft.github.io/monaco-editor/docs.html?utm_source=chatgpt.com "Monaco Editor API"
[6]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.IStandaloneCodeEditor.html?utm_source=chatgpt.com "IStandaloneCodeEditor | Monaco Editor API"
[7]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.ICodeEditor.html?utm_source=chatgpt.com "ICodeEditor | Monaco Editor API - Microsoft Open Source"
[8]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.IMouseTargetViewZone.html?utm_source=chatgpt.com "IMouseTargetViewZone | Monaco Editor API"
[9]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/languages.HoverProvider.html?utm_source=chatgpt.com "HoverProvider | Monaco Editor API"
[10]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/languages.InlineCompletionsProvider.html?utm_source=chatgpt.com "InlineCompletionsProvider | Monaco Editor API"
[11]: https://stackoverflow.com/questions/74880104/monaco-editor-prevent-line-decorations-from-expanding?utm_source=chatgpt.com "Monaco editor prevent line decorations from expanding"
[12]: https://github.com/microsoft/monaco-editor/issues/4189?utm_source=chatgpt.com "[Bug] Inline suggestion with completion widget will hide the ..."
[13]: https://liveblocks.io/docs/guides/how-to-create-a-collaborative-code-editor-with-monaco-yjs-nextjs-and-liveblocks?utm_source=chatgpt.com "How to create a collaborative code editor with Monaco, Yjs ..."
[14]: https://www.checklyhq.com/blog/customizing-monaco/?utm_source=chatgpt.com "Monaco Editor Custom Language & Code Completion"
[15]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.IInlineSuggestOptions.html?utm_source=chatgpt.com "IInlineSuggestOptions | Monaco Editor API"
[16]: https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.IViewZone.html?utm_source=chatgpt.com "IViewZone | Monaco Editor API"
[17]: https://stackoverflow.com/questions/68389510/how-to-import-the-monaco-istandalonecodeeditor-interface-correctly-in-vue3compo?utm_source=chatgpt.com "How to import the Monaco IStandaloneCodeEditor ..."
[18]: https://github.com/SurenAt93/monaco-react/issues/38?utm_source=chatgpt.com "Issues to set Model Markers #38"
[19]: https://stackoverflow.com/questions/78243868/how-to-enforce-monaco-editor-to-render-markers-that-i-set-to-dedicated-model?utm_source=chatgpt.com "How to enforce Monaco Editor to render markers that I set ..."
