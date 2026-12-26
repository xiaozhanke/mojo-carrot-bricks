# 卜卜雪人 · 积木工坊

一个基于 Three.js + React 构建的 3D 交互式卜卜雪人积木网页（2,123 块实体级咬合积木，10 步组装），内藏完整卜卜与蓝海星心彩蛋，支持礼盒开箱、分步拼搭、脱/穿雪人装、摘戴小橘帽、3D 零件盘点、物理推倒复原与纪念卡导出。

![卜卜雪人成品预览](./docs/preview.png)

## 本地运行

需要 Node.js 22+（支持 `--experimental-strip-types` 运行校验脚本）。

```bash
npm install
npm run dev
```

启动后访问 `http://localhost:5173/`。

## 常用命令

```bash
npm run build            # 生产构建（输出至 dist/）
npm run preview          # 预览生产构建
npm run verify:blueprint # 校验 3D 蓝图结构连通性与对称性
npm run verify:plan      # 校验 10 步 / 80 节拼搭计划零悬空
```
