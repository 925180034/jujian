const catalogs = {
  openai: { name:'OpenAI', endpoint:'https://api.openai.com/v1', policy:'https://developers.openai.com/api/docs/guides/your-data' },
  deepseek: { name:'DeepSeek', endpoint:'https://api.deepseek.com/v1', policy:'https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-privacy-policy.html' },
  qwen: { name:'阿里云百炼（北京）', endpoint:'https://dashscope.aliyuncs.com/compatible-mode/v1', policy:'https://help.aliyun.com/zh/model-studio/privacy-notice' },
  gemini: { name:'Google Gemini', endpoint:'https://generativelanguage.googleapis.com/v1beta/openai', policy:'https://ai.google.dev/gemini-api/terms' },
};
const openaiRetention = 'OpenAI API 默认不使用输入和输出训练模型，组织主动选择共享时例外。本次关闭为蒸馏或评测保存输出。滥用监控日志可能包含输入和输出，默认最多保留 30 天，法律要求或保护服务、第三方免受伤害时可能延长。部分模型的加密提示缓存最多保留 24 小时。';
export function providerSettings(env = process.env) {
  const provider = env.LLM_PROVIDER?.trim().toLowerCase() || 'openai';
  const catalog = Object.hasOwn(catalogs,provider) ? catalogs[provider] : undefined;
  const model = env.LLM_MODEL?.trim() || (provider === 'openai' ? 'gpt-4o-mini' : '');
  const retention = provider === 'openai' ? openaiRetention : env.LLM_RETENTION_NOTICE?.trim();
  const apiKey = env.LLM_API_KEY?.trim() || (provider === 'openai' ? env.OPENAI_API_KEY?.trim() : '');
  const urls = [env.LLM_BASE_URL, ...(provider === 'openai' ? [env.OPENAI_BASE_URL] : [])];
  const official = catalog && urls.every(url=>!url || url.trim().replace(/\/+$/,'') === catalog.endpoint);
  return {provider, model, retention, apiKey: official && model && retention ? apiKey || '' : ''};
}
export function providerDetails(config) {
  return catalogs[config.provider ?? 'openai'];
}
export function processingNotice(config) {
  return '分析服务使用 HTTPS 转发本次预览，仅在内存中保留结果 5 分钟供重试。' +
    (config.retention || ((config.provider ?? 'openai') === 'openai' ? openaiRetention : '需由服务运营者配置适用的材料处理说明。'));
}
