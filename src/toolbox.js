// toolbox.js —— 冷门工具的用法说明（2026-11-30 上下文瘦身）。
//
// 以前桥接每轮唤醒都点名绘图工具，还带一长串参数提示；主人要求这些「用到才查」。
// 现在唤醒里只留一句指针，正文收在这里，由 stellar_toolbox(topic=...) 现取。
// 这里只写「工具名 + 什么时候用 + 关键约束」，不复制 schema 的全部参数，避免两处漂移。
export const TOOLBOX_TOPICS = {
  drawing: '绘图：函数图 / 参数曲线 / 极坐标曲线 / 思维导图',
  files: '文件柜：列目录、读文档、把文件正式存下来',
  memory: '记忆库：目录、话题、原话、事实、侧写、见闻',
  notepad: '记事本：主人让你长期记的长内容（模板/流程/设定），按需读',
  pdf: 'PDF：目录、按章读正文、按图注找插图',
  town: '鱼缸小镇：规则与近况文件、此刻/大厅/回顾/相册',
  image: '找图与生图：网图搜索、化学结构式、药品包装、AI 生图',
  bili: 'B站：看视频、评论区、找字幕、发动态/评论/分享',
  qzone: 'QQ空间：读说说/评论、点赞、发说说、看卡片',
};

const TOPICS = {
  drawing: [
    '【绘图】三个工具都是自绘 SVG 再转 PNG，精确、不编造，生成后把返回的文件路径交给 qq_send_image 发出去。',
    '· mcp__diagram__plot_function：y=f(x)，可 1–4 条曲线，支持 domain、切线 tangent、积分 integral（阴影+数值）。',
    '· mcp__diagram__plot_curve：参数方程 x(t)/y(t) 或极坐标 r(theta)，可 1–3 条，支持 domain。',
    '· mcp__diagram__draw_mindmap：层级思维导图，中心主题 + 分支，适合章节框架、知识树。',
    '不要用 image_generate 画函数图或结构图，也不要用 diagram_apply 画精确曲线。',
  ].join('\n'),
  files: [
    '【文件柜】主人的文档放在文件柜里，不会自动进上下文。',
    '· stellar_file_list：先看有哪些文件（名字/类型/大小/时间）。',
    '· stellar_file_read：读一个文件；支持 PDF/Word/PPT/Excel/文本，长文档会分段。',
    '· stellar_file_save：主人说「存下来/收好/放进文件柜」时必须真的调它；text/path/url/messageId 四选一。',
    '· 聊天里的附件也可以按 messageId / name 读；非主人只能读本会话合并转发里的文件。',
  ].join('\n'),
  memory: [
    '【记忆库】唤醒只带目录（标题），正文按需查，别凭标题编。',
    '· stellar_memory_catalog：看完整目录（话题标题、主体、页）。',
    '· stellar_memory_search：按关键词搜；stellar_memory_read：按 mem_ id 或关键词读原文。',
    '· stellar_memory_topic：读一个话题的完整对话；stellar_memory_fact：生日/忌口/约定这类短事实。',
    '· stellar_memory_zone：B站/好友爱看见闻；stellar_person_memory：按人查。',
    '· stellar_memory_page：读某个主体的记忆页（pageId 读正文，不填列最近几页）。',
  ].join('\n'),
  notepad: [
    '【记事本】和「重要事实」不是一回事：事实短、会注入；记事本存长内容，默认不进唤醒。',
    '· 主人说「记一下/以后用这个模板/记住这段」时，用 stellar_notepad action=save，title 写清楚，text 放全文。',
    '· 主人问「之前让你记的请假模板/流程」时，先 list 或 search，再 read 取正文；不要凭印象复述。',
    '· list 只回标题和字数；read 才回正文；update/delete 按 id 改或删。',
  ].join('\n'),
  pdf: [
    '【PDF】换行/章节问题先看目录，不要整本读进上下文。',
    '· stellar_pdf action=outline：章节目录（页码可能是插值，会标 confidence）。',
    '· action=read：chapter 或 page/pages（如 "199-208"）读正文；单次最多 40 页/12000 字。',
    '· action=figure：figure="7-5" 按图注裁图；找不到会如实说，不编图。',
  ].join('\n'),
  town: [
    '【小镇】唤醒里只有一句指针，完整规则和近况在文件里。',
    '· stellar_prompt_file(file="town")：读规则+近况（游戏里你叫 Fugu）。',
    '· stellar_town_now：一次给全（此刻、大厅、今天、三天回顾）；status 看实时，recall 看三天，album 看相册。',
    '· 要玩/出门用 fishbowl_town_go 写打算，或 stellar_town_place 去码头/电玩城/做东西。',
  ].join('\n'),
  image: [
    '【找图与生图】',
    '· stellar_web_image：真的上网搜图并下载；普通图/药品包装每天 30 张，化学结构式不占额度。先用 list 看今天有什么，再用 qq_send_image 发本地路径。',
    '· 化学结构式给 name/cas/smiles，走 PubChem 精确结构；药品包装给通用名/商品名/规格/厂家，会 OCR 校验。',
    '· image_generate：AI 生图（每天 3 张），只用于画不要求精确的内容；函数图/结构图用绘图工具。',
  ].join('\n'),
  bili: [
    '【B站】看视频用 stellar_bili_watch（自动抠 BV、抓字幕/热评）；细节用 stellar_bili_find 按问题找时间戳。',
    '· 评论区用 stellar_bili_comments；找选题用 stellar_bili_feed；主人自己的历史/收藏用 stellar_bili_my、stellar_bili_history。',
    '· 发动态/评论/分享分别是 stellar_bili_post、stellar_bili_comment、stellar_bili_share；默认演练，带 go=true 才真发。',
  ].join('\n'),
  qzone: [
    '【QQ空间】读主人/自己的说说用 stellar_qzone_read；卡片用 stellar_qzone_card。',
    '· 点赞/评论用 stellar_qzone_react（非主人的评论默认演练，go=true 才发）。',
    '· 发说说用 stellar_qzone_post（先不带 go 演练，确认正文/配图再发）。',
  ].join('\n'),
};

/** topic 为空/不认识时返回目录；认识就返回那一块正文。 */
export function toolboxText(topic = '') {
  const key = String(topic ?? '').trim().toLowerCase();
  if (!key || key === 'list' || !TOPICS[key]) {
    return [
      '【工具箱】这些工具的用法不常驻，按需查：',
      ...Object.entries(TOOLBOX_TOPICS).map(([k, v]) => '· ' + k + '：' + v),
      '用法：stellar_toolbox(topic="drawing"|"files"|...)；查完就去做，别把整份说明复述给主人。',
    ].join('\n');
  }
  return TOPICS[key];
}
