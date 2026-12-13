export const cloudProviders = {
  githave: {
    name: 'GitHave AI',
    apiUrl: 'https://api.githave.com/v1/',
    type: 'githave',
    models: ['auto', 'openai', 'qwen']
  },
  siliconflow: {
    name: '硅基流动',
    apiUrl: 'https://api.siliconflow.cn/v1/',
    type: 'openai',
    models: [
      'BAAI/bge-large-zh-v1.5',
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen2.5-Coder-7B-Instruct',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'meta-llama/Llama-3.1-405B-Instruct',
      'meta-llama/Llama-3.1-70B-Instruct',
      'meta-llama/Llama-3.1-8B-Instruct',
      'THUDM/glm-4-9b-chat',
      'google/gemma-2-9b-it',
      'mistralai/Mistral-7B-Instruct-v0.3'
    ]
  },
  qwen: {
    name: '阿里云百炼',
    apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    type: 'qwen',
    models: [
      'qwen-max',
      'qwen-plus',
      'qwen-turbo',
      'qwen-long',
      'qwen2.5-72b-instruct',
      'qwen2.5-32b-instruct',
      'qwen2.5-14b-instruct',
      'qwen2.5-7b-instruct',
      'qwen2.5-coder-32b-instruct',
      'qwen2.5-coder-14b-instruct',
      'qwen2.5-coder-7b-instruct'
    ]
  },
  openai: {
    name: 'OpenAI',
    apiUrl: 'https://api.openai.com/v1/',
    type: 'openai',
    models: [
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4-turbo',
      'gpt-4',
      'gpt-3.5-turbo',
      'o1-preview',
      'o1-mini'
    ]
  },
  deepseek: {
    name: 'DeepSeek',
    apiUrl: 'https://api.deepseek.com/chat/completions',
    type: 'openai',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  doubao: {
    name: '火山引擎豆包',
    apiUrl: 'https://ark.cn-beijing.volces.com/api/v3/',
    type: 'doubao',
    models: ['doubao-pro-32k', 'doubao-pro-4k', 'doubao-lite-32k', 'doubao-lite-4k']
  },
  anthropic: {
    name: 'Anthropic',
    apiUrl: 'https://api.anthropic.com/v1/',
    type: 'anthropic',
    models: [
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022',
      'claude-3-opus-20240229',
      'claude-3-sonnet-20240229',
      'claude-3-haiku-20240307'
    ]
  },
  moonshot: {
    name: '月之暗面 Kimi',
    apiUrl: 'https://api.moonshot.cn/v1/',
    type: 'openai',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k']
  },
  zhipu: {
    name: '智谱AI',
    apiUrl: 'https://open.bigmodel.cn/api/paas/v4/',
    type: 'zhipu',
    models: ['glm-4-plus', 'glm-4-0520', 'glm-4', 'glm-4-air', 'glm-4-airx', 'glm-4-flash']
  }
}

// —— 预设嵌入模型供应商配置 ——
export const embeddingProviders = {
  githave: {
    name: 'GitHave AI',
    apiUrl: 'https://api.githave.com/v1/',
    type: 'githave',
    models: ['BAAI/bge-large-zh-v1.5', 'text-embedding-3-large', 'text-embedding-3-small']
  },
  siliconflow: {
    name: '硅基流动',
    apiUrl: 'https://api.siliconflow.cn/v1/',
    type: 'openai',
    models: [
      'BAAI/bge-large-zh-v1.5',
      'BAAI/bge-m3',
      'netease-youdao/bce-embedding-base_v1',
      'jinaai/jina-embeddings-v2-base-zh'
    ]
  },
  qwen: {
    name: '阿里云百炼',
    apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    type: 'qwen',
    models: [
      'text-embedding-v1',
      'text-embedding-v2',
      'text-embedding-async-v1',
      'text-embedding-async-v2'
    ]
  },
  openai: {
    name: 'OpenAI',
    apiUrl: 'https://api.openai.com/v1/',
    type: 'openai',
    models: ['text-embedding-3-large', 'text-embedding-3-small', 'text-embedding-ada-002']
  },
  zhipu: {
    name: '智谱AI',
    apiUrl: 'https://open.bigmodel.cn/api/paas/v4/',
    type: 'zhipu',
    models: ['embedding-2']
  }
}
