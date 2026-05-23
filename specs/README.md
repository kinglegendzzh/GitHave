# SDD 规范目录

业务功能的"需求—方案—任务"三层文档，作为 AI 协作开发的事实源。

详细工作流见 [`.claude/rules/sdd-workflow.md`](../.claude/rules/sdd-workflow.md)。

## 目录结构

```
specs/
├── README.md            ← 本文件
├── 000-template/        ← 模板，新功能拷贝起步
│   ├── spec.md
│   ├── plan.md
│   └── tasks.md
└── <NNN>-<name>/        ← 实际功能（编号递增）
```

## 快速开始

```bash
# 复制模板
cp -r specs/000-template specs/001-my-feature

# 或在 Claude Code 中使用 skill
> /new-spec my-feature
```

然后按顺序填写：

1. **spec.md**（你主导，让 Claude 用 `AskUserQuestion` 采访式辅助）
2. **plan.md**（Claude 基于 spec 生成，你审核拍板）
3. **tasks.md**（Claude 基于 spec + plan 拆解，你审核完整性）

## 何时用 SDD

| 场景 | 做法 |
|---|---|
| 改一行 / 修拼写 | 直接编码 |
| 1-3 文件的小功能 | Plan Mode → 编码 |
| 完整功能、新模块、跨多文件 | **SDD 三层文档** |
| v1 → v2 页面迁移 | SDD 简化版（plan + tasks 即可）或使用 skill `migrate-v1-to-v2` |
