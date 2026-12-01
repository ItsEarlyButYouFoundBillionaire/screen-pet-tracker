// Decides whether an activity sample is work, distraction, or neutral.
// User overrides from config always win; built-in rules are the fallback.

const WORK_APPS = [
  'code', 'visual studio code', 'cursor', 'xcode', 'intellij', 'webstorm', 'pycharm',
  'terminal', 'iterm', 'iterm2', 'warp', 'ghostty', 'alacritty', 'kitty',
  'figma', 'sketch', 'blender', 'notion', 'obsidian', 'linear', 'postman',
  'tableplus', 'docker', 'android studio', 'sublime text', 'zed', 'numbers',
  'pages', 'keynote', 'excel', 'word', 'powerpoint', 'claude',
];

const DISTRACTION_APPS = [
  'netflix', 'steam', 'epic games', 'battle.net', 'minecraft', 'league of legends',
  'tv', 'quicktime player', 'iina', 'vlc', 'photos',
];

const NEUTRAL_APPS = [
  'slack', 'mail', 'messages', 'whatsapp', 'telegram', 'discord', 'zoom',
  'facetime', 'calendar', 'finder', 'system settings', 'music', 'spotify',
];

const BROWSERS = ['safari', 'google chrome', 'chrome', 'arc', 'firefox', 'brave browser', 'microsoft edge', 'opera', 'vivaldi', 'dia', 'comet'];

const WORK_DOMAINS = [
  'github.com', 'gitlab.com', 'stackoverflow.com', 'stackexchange.com', 'claude.ai',
  'chatgpt.com', 'openai.com', 'docs.google.com', 'sheets.google.com', 'drive.google.com',
  'notion.so', 'linear.app', 'figma.com', 'vercel.com', 'supabase.com', 'localhost',
  'developer.mozilla.org', 'npmjs.com', 'anthropic.com', 'colab.research.google.com',
  'kaggle.com', 'huggingface.co', 'leetcode.com', 'coursera.org', 'udemy.com',
];

const DISTRACTION_DOMAINS = [
  'youtube.com', 'instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'reddit.com',
  'tiktok.com', 'netflix.com', 'twitch.tv', 'primevideo.com', 'hotstar.com', 'discord.com',
  'pinterest.com', '9gag.com', 'hulu.com', 'crunchyroll.com',
  'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'onlyfans.com', 'redtube.com',
  'youporn.com', 'spankbang.com', 'stripchat.com', 'chaturbate.com',
];

// Fallback when the URL isn't available: recognize sites from the window title.
const TITLE_HINTS = [
  [/youtube/i, 'distraction'], [/instagram/i, 'distraction'], [/netflix/i, 'distraction'],
  [/reddit/i, 'distraction'], [/twitch/i, 'distraction'], [/tiktok/i, 'distraction'],
  [/\btwitter\b|\bx\.com\b/i, 'distraction'], [/prime video|hotstar/i, 'distraction'],
  [/github|gitlab/i, 'work'], [/stack overflow/i, 'work'], [/localhost|127\.0\.0\.1/i, 'work'],
  [/claude|chatgpt|gemini/i, 'work'], [/figma|notion|linear/i, 'work'],
  [/leetcode|kaggle|hugging ?face/i, 'work'], [/docs|documentation|tutorial/i, 'work'],
  [/porn|\bxxx\b|hentai|xvideos|xnxx|xhamster|onlyfans|chaturbate|stripchat/i, 'distraction'],
];

// Obvious-education fast pass for YouTube video titles — Claude refines the rest.
const YT_EDU = /tutorial|course|lecture|leetcode|algorithm|data structure|system design|interview|programming|coding|developer|software|javascript|typescript|python|react|next\.?js|node\.?js|rust|golang|docker|kubernetes|aws|supabase|machine learning|neural|deep learning|llm|claude|gpt|open ?ai|crash course|explained|how to (code|build|make)|freecodecamp|fireship|startup|founder|y combinator|finance|investing|trading strategy/i;

function isYouTube(sample) {
  const d = sample.url ? domainOf(sample.url) : null;
  if (d && (d === 'youtube.com' || d.endsWith('.youtube.com'))) return true;
  return /- YouTube\b|^\(\d+\).* - YouTube/.test(sample.title || '') || /YouTube/.test(sample.title || '');
}

function youtubeVideoKey(title) {
  // strip "(3) " unread-count prefix and " - YouTube" suffix
  return (title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube.*$/i, '').trim();
}

function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; }
}

function matchDomain(domain, list) {
  return list.some(d => domain === d || domain.endsWith('.' + d));
}

/**
 * sample: { app, title, url }
 * config: { apps: {}, domains: {} } user overrides
 * returns 'work' | 'distraction' | 'neutral'
 */
function categorize(sample, config) {
  const app = (sample.app || '').toLowerCase();
  const title = sample.title || '';
  const domain = sample.url ? domainOf(sample.url) : null;

  // 1. User overrides win.
  for (const [name, cat] of Object.entries(config.apps || {})) {
    if (app === name.toLowerCase()) return cat;
  }
  if (domain) {
    for (const [d, cat] of Object.entries(config.domains || {})) {
      if (matchDomain(domain, [d.toLowerCase()])) return cat;
    }
  }

  // 2. Browser → judge by domain, then title.
  if (BROWSERS.some(b => app.includes(b))) {
    if (isYouTube(sample)) {
      const vid = youtubeVideoKey(title);
      if (vid && YT_EDU.test(vid)) return 'work';
      return 'distraction'; // default until the classifier cache says otherwise
    }
    if (domain) {
      if (matchDomain(domain, WORK_DOMAINS)) return 'work';
      if (matchDomain(domain, DISTRACTION_DOMAINS)) return 'distraction';
    }
    for (const [re, cat] of TITLE_HINTS) {
      if (re.test(title)) return cat;
    }
    return 'neutral';
  }

  // 3. Native apps.
  if (WORK_APPS.some(a => app.includes(a))) return 'work';
  if (DISTRACTION_APPS.some(a => app.includes(a))) return 'distraction';
  if (NEUTRAL_APPS.some(a => app.includes(a))) return 'neutral';

  return 'neutral';
}

module.exports = { categorize, domainOf, isYouTube, youtubeVideoKey };
