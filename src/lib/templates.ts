export type PromptTemplate = {
  id: string;
  label: string;
  prompt: string;
};

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: "caffeine",
    label: "咖啡因追踪器",
    prompt:
      "做一个记录每日咖啡因摄入的应用：选择饮品（美式、拿铁、茶等）和杯数，显示今日摄入量与建议上限的进度条，超标时提醒，并用图表展示最近 7 天的趋势。",
  },
  {
    id: "kanban",
    label: "项目看板",
    prompt:
      "做一个个人项目看板：创建多个项目，每个项目有「待办 / 进行中 / 已完成」三列，任务可以点击或拖拽移动，可设置优先级和截止日期，数据保存在本地。",
  },
  {
    id: "expense",
    label: "极简记账",
    prompt:
      "做一个极简记账应用：快速记录收入和支出、选择分类、设置月度预算，查看本月总支出、分类占比图表和按日期筛选的明细。",
  },
  {
    id: "reading",
    label: "读书笔记",
    prompt:
      "做一个读书笔记应用：管理想读、在读、读完的书，记录评分、摘录和标签，支持按状态与标签筛选，并有简洁的阅读统计。",
  },
  {
    id: "coffee-site",
    label: "独立咖啡店官网",
    prompt:
      "为一家虚构的独立咖啡店做一个有设计感的官网：品牌故事、菜单、营业时间、地址和联系方式，带滚动动画，并适配手机。",
  },
  {
    id: "pomodoro",
    label: "番茄钟",
    prompt:
      "做一个番茄专注应用：25 分钟专注计时与休息切换、任务列表、今日完成统计，可以切换浅色和深色主题。",
  },
  {
    id: "habit",
    label: "习惯打卡",
    prompt:
      "做一个习惯打卡应用：创建习惯、每天打卡、显示连续天数与月历视图，并支持简单的统计。",
  },
  {
    id: "travel",
    label: "旅行计划",
    prompt:
      "做一个旅行计划应用：按天安排行程、添加地点和预算，显示行程时间线与总预算，数据本地保存。",
  },
];

export function pickRandomTemplate(current?: string): PromptTemplate {
  const pool = PROMPT_TEMPLATES.filter((template) => template.prompt !== current);
  const list = pool.length > 0 ? pool : PROMPT_TEMPLATES;
  return list[Math.floor(Math.random() * list.length)];
}
