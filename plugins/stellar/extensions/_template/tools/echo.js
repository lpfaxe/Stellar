export const tool = {
  name: 'echo',
  description: '示例扩展工具：把 text 原样回显，用来确认扩展工具链通了。',
  input: {
    text: { type: 'string', required: true, description: '要回显的文字' },
  },
  async handler(args) {
    const text = String(args && args.text != null ? args.text : '');
    return { ok: true, echo: text, length: text.length };
  },
};
