export const card = {
  id: 'status',
  title: '示例扩展状态',
  tab: 'developer',
  order: 900,
  html: [
    '<p>这张卡由扩展 <code>__ID__</code> 注册，停用扩展后会自动消失。</p>',
    '<p>工具：<code>stellar_ext___ID___echo</code>；任务：<code>heartbeat</code>（每小时）。</p>',
  ].join(''),
};
