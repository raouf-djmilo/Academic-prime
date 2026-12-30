// Curated 44-Topic Deck with Concept Graphs for VoxDuel (Revision 25A)
// Supports deterministic seeded non-repeating draws across all players sharing room.seed.
import { createSeededRng, seededShuffle } from '../../core/seededRng';
import type { TopicCard } from './types';

export const VOX_TOPIC_DECK: TopicCard[] = [
  // Daily Life (6)
  {
    id: 'barber-shop',
    title: 'Barber Shop',
    category: 'Daily Life',
    hint: 'Ask about haircuts, styles, waiting, or grooming habits.',
    exampleStarter: 'How often do you usually visit...',
    conceptGraph: {
      core: ['barber', 'haircut', 'hair', 'salon', 'trim', 'shave', 'beard', 'style', 'fade', 'grooming', 'appointment'],
      actions: ['cut', 'shave', 'trim', 'wait', 'book', 'comb', 'wash', 'dry', 'style', 'visit', 'pay', 'choose', 'tip'],
      objects: ['scissors', 'razor', 'clipper', 'mirror', 'chair', 'towel', 'comb', 'gel', 'cream', 'cape', 'beard'],
    },
  },
  {
    id: 'coffee-shop',
    title: 'Coffee Shop',
    category: 'Daily Life',
    hint: 'Ask about ordering drinks, working at cafes, or tea vs coffee.',
    exampleStarter: 'Do you prefer studying inside...',
    conceptGraph: {
      core: ['coffee', 'cafe', 'tea', 'espresso', 'latte', 'barista', 'drink', 'cup', 'caffeine', 'shop', 'menu'],
      actions: ['order', 'drink', 'brew', 'sit', 'meet', 'work', 'study', 'pour', 'taste', 'chat', 'wait', 'relax'],
      objects: ['mug', 'cup', 'bean', 'milk', 'sugar', 'machine', 'pastry', 'table', 'wifi', 'chair', 'foam', 'ice'],
    },
  },
  {
    id: 'grocery-market',
    title: 'Grocery Market',
    category: 'Daily Life',
    hint: 'Ask about food shopping, fresh produce, or budgeting.',
    exampleStarter: 'What do you always check before...',
    conceptGraph: {
      core: ['grocery', 'market', 'supermarket', 'food', 'fruit', 'vegetable', 'produce', 'shopping', 'price', 'fresh', 'organic'],
      actions: ['buy', 'shop', 'cook', 'compare', 'check', 'pick', 'carry', 'pay', 'save', 'choose', 'spend', 'list'],
      objects: [
        'basket', 'cart', 'bag', 'receipt', 'shelf', 'apple', 'bread', 'milk', 'checkout', 'label', 'cash',
        'cookie', 'cookies', 'biscuit', 'biscuits', 'snack', 'snacks', 'chocolate', 'cake', 'cheese',
        'egg', 'butter', 'sugar', 'flour', 'juice', 'pasta', 'rice', 'meat', 'chicken', 'fish',
        'onion', 'tomato', 'potato', 'banana', 'orange',
      ],
    },
  },
  {
    id: 'neighborhood',
    title: 'Your Neighborhood',
    category: 'Daily Life',
    hint: 'Ask about neighbors, parks, quiet streets, or local shops.',
    exampleStarter: 'What makes a neighborhood feel...',
    conceptGraph: {
      core: ['neighborhood', 'street', 'area', 'neighbor', 'community', 'home', 'house', 'apartment', 'local', 'safe', 'quiet', 'city'],
      actions: ['live', 'walk', 'meet', 'greet', 'build', 'play', 'move', 'rent', 'know', 'share', 'visit', 'explore'],
      objects: ['park', 'shop', 'school', 'road', 'tree', 'building', 'balcony', 'sidewalk', 'cafe', 'bakery', 'bridge'],
    },
  },
  {
    id: 'weekend-plans',
    title: 'Weekend Plans',
    category: 'Daily Life',
    hint: 'Ask about free time, outings with friends, or relaxing.',
    exampleStarter: 'How do you like to spend...',
    conceptGraph: {
      core: ['weekend', 'saturday', 'sunday', 'holiday', 'free', 'time', 'fun', 'rest', 'leisure', 'plan', 'day'],
      actions: ['relax', 'sleep', 'travel', 'hang', 'visit', 'watch', 'play', 'cook', 'hike', 'meet', 'spend', 'enjoy'],
      objects: ['friend', 'family', 'movie', 'beach', 'park', 'game', 'restaurant', 'home', 'bed', 'picnic', 'trip'],
    },
  },
  {
    id: 'cooking-dinner',
    title: 'Cooking Dinner',
    category: 'Daily Life',
    hint: 'Ask about recipes, favorite meals, or eating out vs home.',
    exampleStarter: 'Which dish do you enjoy cooking...',
    conceptGraph: {
      core: ['cook', 'dinner', 'meal', 'kitchen', 'recipe', 'food', 'dish', 'ingredient', 'taste', 'spicy', 'homemade', 'chef'],
      actions: ['chop', 'bake', 'fry', 'boil', 'mix', 'eat', 'prepare', 'serve', 'taste', 'try', 'learn', 'share'],
      objects: ['pan', 'pot', 'knife', 'oven', 'stove', 'plate', 'spice', 'salt', 'oil', 'rice', 'pasta', 'soup'],
    },
  },

  // Nature (6)
  {
    id: 'forests',
    title: 'Forests',
    category: 'Nature',
    hint: 'Ask about trees, wildlife, hiking, or protecting woodland.',
    exampleStarter: 'Why do you think forests are...',
    conceptGraph: {
      core: ['forest', 'tree', 'wood', 'nature', 'wildlife', 'jungle', 'leaf', 'green', 'oxygen', 'climate', 'ecosystem', 'habitat'],
      actions: ['grow', 'protect', 'plant', 'hike', 'walk', 'camp', 'cut', 'burn', 'breathe', 'save', 'explore', 'shelter'],
      objects: ['animal', 'bird', 'river', 'path', 'branch', 'root', 'soil', 'shade', 'tent', 'fire', 'deer', 'rain'],
    },
  },
  {
    id: 'ocean-beaches',
    title: 'Ocean & Beaches',
    category: 'Nature',
    hint: 'Ask about swimming, waves, coastal towns, or sea plastic.',
    exampleStarter: 'Have you ever noticed how clean...',
    conceptGraph: {
      core: ['ocean', 'sea', 'beach', 'coast', 'wave', 'sand', 'water', 'marine', 'tide', 'island', 'summer', 'shore'],
      actions: ['swim', 'surf', 'walk', 'float', 'dive', 'pollute', 'clean', 'relax', 'watch', 'sail', 'visit', 'sunbathe'],
      objects: ['fish', 'shell', 'boat', 'sun', 'sunset', 'towel', 'umbrella', 'plastic', 'coral', 'rock', 'salt', 'whale'],
    },
  },
  {
    id: 'weather-seasons',
    title: 'Weather & Seasons',
    category: 'Nature',
    hint: 'Ask about rain, heatwaves, winter, or favorite seasons.',
    exampleStarter: 'Which season matches your mood...',
    conceptGraph: {
      core: ['weather', 'season', 'rain', 'snow', 'wind', 'sun', 'winter', 'summer', 'spring', 'autumn', 'temperature', 'climate'],
      actions: ['change', 'rain', 'snow', 'blow', 'freeze', 'melt', 'shine', 'wear', 'prefer', 'check', 'forecast', 'cool'],
      objects: ['umbrella', 'coat', 'cloud', 'storm', 'sunlight', 'jacket', 'boots', 'scarf', 'sky', 'heat', 'ice'],
    },
  },
  {
    id: 'mountains',
    title: 'Mountains',
    category: 'Nature',
    hint: 'Ask about climbing, fresh air, views, or mountain villages.',
    exampleStarter: 'Would you rather hike up a...',
    conceptGraph: {
      core: ['mountain', 'hill', 'peak', 'summit', 'cliff', 'valley', 'altitude', 'nature', 'landscape', 'hiking', 'trail', 'fresh'],
      actions: ['climb', 'hike', 'walk', 'camp', 'ski', 'explore', 'breathe', 'reach', 'photograph', 'descend', 'enjoy'],
      objects: ['boot', 'backpack', 'rope', 'map', 'tent', 'rock', 'snow', 'view', 'lake', 'pine', 'jacket', 'compass'],
    },
  },
  {
    id: 'city-parks',
    title: 'City Parks',
    category: 'Nature',
    hint: 'Ask about green spaces, jogging, picnics, or relaxing outdoors.',
    exampleStarter: 'How important are public parks...',
    conceptGraph: {
      core: ['park', 'garden', 'green', 'grass', 'lawn', 'tree', 'outdoor', 'public', 'nature', 'air', 'space', 'flower'],
      actions: ['jog', 'run', 'walk', 'sit', 'picnic', 'play', 'relax', 'feed', 'plant', 'exercise', 'read', 'gather'],
      objects: ['bench', 'fountain', 'pond', 'path', 'playground', 'bicycle', 'dog', 'bird', 'blanket', 'shade', 'gate'],
    },
  },
  {
    id: 'pets-animals',
    title: 'Pets & Animals',
    category: 'Nature',
    hint: 'Ask about cats, dogs, caring for pets, or wild animals.',
    exampleStarter: 'What responsibility surprises people most...',
    conceptGraph: {
      core: ['pet', 'animal', 'dog', 'cat', 'bird', 'puppy', 'kitten', 'wildlife', 'zoo', 'companion', 'loyal', 'care'],
      actions: ['adopt', 'feed', 'walk', 'train', 'play', 'pet', 'care', 'clean', 'protect', 'keep', 'love', 'bark'],
      objects: ['collar', 'leash', 'bowl', 'cage', 'toy', 'vet', 'fur', 'tail', 'food', 'bed', 'shelter'],
    },
  },

  // Tech (6)
  {
    id: 'smartphones',
    title: 'Smartphones',
    category: 'Tech',
    hint: 'Ask about screen time, apps, notifications, or battery life.',
    exampleStarter: 'How many hours a day do...',
    conceptGraph: {
      core: ['phone', 'smartphone', 'mobile', 'screen', 'app', 'battery', 'notification', 'device', 'digital', 'android', 'iphone', 'internet'],
      actions: ['scroll', 'call', 'text', 'charge', 'download', 'check', 'use', 'mute', 'limit', 'upgrade', 'capture', 'unlock'],
      objects: ['camera', 'charger', 'cable', 'case', 'keyboard', 'button', 'speaker', 'headphones', 'data', 'wifi', 'photo'],
    },
  },
  {
    id: 'social-media',
    title: 'Social Media',
    category: 'Tech',
    hint: 'Ask about sharing photos, short videos, privacy, or staying connected.',
    exampleStarter: 'Do you think social media helps...',
    conceptGraph: {
      core: ['social', 'media', 'post', 'video', 'profile', 'follower', 'privacy', 'algorithm', 'online', 'platform', 'feed', 'trend'],
      actions: ['share', 'post', 'follow', 'like', 'comment', 'scroll', 'block', 'upload', 'watch', 'connect', 'compare', 'limit'],
      objects: ['photo', 'reel', 'story', 'message', 'account', 'screen', 'phone', 'laptop', 'ad', 'meme', 'link'],
    },
  },
  {
    id: 'online-shopping',
    title: 'Online Shopping',
    category: 'Tech',
    hint: 'Ask about delivery speed, reviews, returns, or buying in stores.',
    exampleStarter: 'What do you look for in...',
    conceptGraph: {
      core: ['online', 'shopping', 'order', 'delivery', 'review', 'price', 'discount', 'return', 'store', 'ecommerce', 'shipping', 'fast'],
      actions: ['buy', 'order', 'deliver', 'return', 'compare', 'pay', 'trust', 'browse', 'cancel', 'track', 'wait', 'read'],
      objects: ['package', 'box', 'card', 'cart', 'website', 'app', 'receipt', 'courier', 'clothes', 'rating', 'coupon'],
    },
  },
  {
    id: 'video-games',
    title: 'Video Games',
    category: 'Tech',
    hint: 'Ask about multiplayer teamwork, focus, genres, or gaming breaks.',
    exampleStarter: 'Can playing team video games...',
    conceptGraph: {
      core: ['game', 'gaming', 'player', 'level', 'multiplayer', 'team', 'console', 'match', 'score', 'skill', 'esports', 'quest'],
      actions: ['play', 'win', 'lose', 'compete', 'stream', 'pause', 'practice', 'chat', 'upgrade', 'level', 'solve', 'team'],
      objects: ['controller', 'keyboard', 'mouse', 'headset', 'screen', 'pc', 'phone', 'map', 'boss', 'rank', 'token'],
    },
  },
  {
    id: 'music-streaming',
    title: 'Music & Podcasts',
    category: 'Tech',
    hint: 'Ask about playlists, headphones, concerts, or learning via podcasts.',
    exampleStarter: 'When do you usually listen to...',
    conceptGraph: {
      core: ['music', 'song', 'podcast', 'playlist', 'audio', 'sound', 'artist', 'album', 'concert', 'melody', 'rhythm', 'voice'],
      actions: ['listen', 'stream', 'sing', 'dance', 'discover', 'repeat', 'record', 'download', 'focus', 'relax', 'play'],
      objects: ['headphones', 'earbuds', 'speaker', 'phone', 'radio', 'guitar', 'piano', 'stage', 'microphone', 'ticket', 'track'],
    },
  },
  {
    id: 'cyber-privacy',
    title: 'Passwords & Privacy',
    category: 'Tech',
    hint: 'Ask about safe browsing, scams, passwords, or personal data.',
    exampleStarter: 'How carefully do you protect your...',
    conceptGraph: {
      core: ['password', 'privacy', 'security', 'data', 'safe', 'hack', 'scam', 'account', 'protect', 'private', 'trust', 'verification'],
      actions: ['lock', 'protect', 'verify', 'leak', 'share', 'update', 'backup', 'trust', 'check', 'delete', 'avoid', 'sign'],
      objects: ['code', 'email', 'phone', 'browser', 'wifi', 'app', 'device', 'identity', 'file', 'message', 'lock'],
    },
  },

  // Travel (6)
  {
    id: 'airports-flights',
    title: 'Airports & Flights',
    category: 'Travel',
    hint: 'Ask about boarding, window seats, delays, or packing light.',
    exampleStarter: 'What is the most stressful part...',
    conceptGraph: {
      core: ['airport', 'flight', 'plane', 'ticket', 'passport', 'gate', 'boarding', 'luggage', 'seat', 'delay', 'pilot', 'travel'],
      actions: ['fly', 'board', 'pack', 'wait', 'land', 'depart', 'check', 'book', 'miss', 'sleep', 'sit', 'arrive'],
      objects: ['suitcase', 'bag', 'window', 'aisle', 'visa', 'belt', 'terminal', 'screen', 'passport', 'security', 'tray'],
    },
  },
  {
    id: 'public-transport',
    title: 'Public Transport',
    category: 'Travel',
    hint: 'Ask about buses, trains, metro rush hours, or ticket costs.',
    exampleStarter: 'How reliable is public transport in...',
    conceptGraph: {
      core: ['bus', 'train', 'metro', 'subway', 'tram', 'transport', 'transit', 'commute', 'station', 'traffic', 'crowd', 'fare'],
      actions: ['ride', 'wait', 'commute', 'miss', 'catch', 'transfer', 'drive', 'reduce', 'arrive', 'delay', 'pay', 'stand'],
      objects: ['ticket', 'card', 'stop', 'platform', 'seat', 'map', 'schedule', 'route', 'door', 'bridge', 'track'],
    },
  },
  {
    id: 'hotels-stay',
    title: 'Hotels & Stays',
    category: 'Travel',
    hint: 'Ask about check-in, breakfast, hostels, or comfort while traveling.',
    exampleStarter: 'What matters most when booking a...',
    conceptGraph: {
      core: ['hotel', 'hostel', 'room', 'stay', 'guest', 'reception', 'booking', 'comfort', 'clean', 'quiet', 'view', 'resort'],
      actions: ['book', 'stay', 'sleep', 'check', 'pack', 'relax', 'cancel', 'pay', 'order', 'rest', 'rate', 'leave'],
      objects: ['bed', 'pillow', 'key', 'shower', 'towel', 'breakfast', 'lobby', 'elevator', 'balcony', 'pool', 'location'],
    },
  },
  {
    id: 'road-trips',
    title: 'Road Trips',
    category: 'Travel',
    hint: 'Ask about long drives, highway stops, maps, or driving playlists.',
    exampleStarter: 'Who would you invite on a...',
    conceptGraph: {
      core: ['road', 'trip', 'car', 'drive', 'highway', 'journey', 'adventure', 'distance', 'route', 'traffic', 'speed', 'scenery'],
      actions: ['drive', 'stop', 'pack', 'navigate', 'explore', 'fuel', 'sing', 'camp', 'photograph', 'plan', 'ride', 'rest'],
      objects: ['wheel', 'seat', 'map', 'gps', 'snack', 'playlist', 'trunk', 'fuel', 'window', 'mirror', 'bridge', 'station'],
    },
  },
  {
    id: 'packing-suitcase',
    title: 'Packing a Suitcase',
    category: 'Travel',
    hint: 'Ask about overpacking, essentials, carry-on bags, or forgetting items.',
    exampleStarter: 'Which item do you always forget...',
    conceptGraph: {
      core: ['pack', 'suitcase', 'bag', 'luggage', 'carry', 'light', 'heavy', 'essential', 'travel', 'list', 'trip', 'weight'],
      actions: ['pack', 'fold', 'forget', 'bring', 'carry', 'weigh', 'zip', 'fit', 'organize', 'prepare', 'choose', 'check'],
      objects: ['clothes', 'shoes', 'charger', 'toothbrush', 'passport', 'jacket', 'bottle', 'wallet', 'umbrella', 'lock', 'pocket'],
    },
  },
  {
    id: 'visiting-new-city',
    title: 'Visiting a New City',
    category: 'Travel',
    hint: 'Ask about landmarks, local food, walking tours, or getting lost.',
    exampleStarter: 'What is the very first thing...',
    conceptGraph: {
      core: ['city', 'tourist', 'travel', 'culture', 'museum', 'landmark', 'guide', 'local', 'street', 'history', 'explore', 'visit'],
      actions: ['visit', 'walk', 'explore', 'try', 'discover', 'photograph', 'ask', 'eat', 'tour', 'learn', 'remember', 'wander'],
      objects: ['map', 'camera', 'building', 'square', 'monument', 'souvenir', 'restaurant', 'bridge', 'market', 'ticket', 'guidebook'],
    },
  },

  // Routines (5)
  {
    id: 'morning-routine',
    title: 'Morning Routine',
    category: 'Routines',
    hint: 'Ask about alarms, breakfast, showering, or starting the day calm.',
    exampleStarter: 'What is the first habit that...',
    conceptGraph: {
      core: ['morning', 'routine', 'alarm', 'wake', 'early', 'habit', 'breakfast', 'energy', 'day', 'rush', 'calm', 'schedule'],
      actions: ['wake', 'snooze', 'brush', 'wash', 'shower', 'eat', 'drink', 'stretch', 'plan', 'leave', 'dress', 'check'],
      objects: ['bed', 'clock', 'phone', 'coffee', 'tea', 'mirror', 'towel', 'toothbrush', 'shoes', 'window', 'sun'],
    },
  },
  {
    id: 'night-sleep',
    title: 'Sleep & Bedtime',
    category: 'Routines',
    hint: 'Ask about sleeping late, screens before bed, dreams, or naps.',
    exampleStarter: 'Do you fall asleep quickly after...',
    conceptGraph: {
      core: ['sleep', 'bedtime', 'night', 'rest', 'dream', 'tired', 'insomnia', 'nap', 'dark', 'quiet', 'hour', 'deep'],
      actions: ['sleep', 'rest', 'yawn', 'read', 'relax', 'wake', 'dream', 'stay', 'scroll', 'dim', 'snore', 'lie'],
      objects: ['bed', 'pillow', 'blanket', 'curtain', 'lamp', 'alarm', 'mattress', 'phone', 'book', 'eye', 'moon'],
    },
  },
  {
    id: 'cleaning-home',
    title: 'Cleaning & Chores',
    category: 'Routines',
    hint: 'Ask about tidying rooms, laundry, dishes, or sharing housework.',
    exampleStarter: 'Which household chore do you dislike...',
    conceptGraph: {
      core: ['clean', 'chore', 'tidy', 'messy', 'neat', 'laundry', 'dish', 'house', 'room', 'dust', 'fresh', 'organize'],
      actions: ['clean', 'wash', 'sweep', 'wipe', 'fold', 'vacuum', 'tidy', 'sort', 'scrub', 'organize', 'share', 'finish'],
      objects: ['broom', 'mop', 'soap', 'sponge', 'sink', 'towel', 'shirt', 'floor', 'desk', 'trash', 'basket'],
    },
  },
  {
    id: 'time-management',
    title: 'Time Management',
    category: 'Routines',
    hint: 'Ask about deadlines, to-do lists, procrastination, or calendars.',
    exampleStarter: 'How do you stop yourself from...',
    conceptGraph: {
      core: ['time', 'schedule', 'plan', 'deadline', 'habit', 'focus', 'busy', 'late', 'early', 'productive', 'priority', 'minute'],
      actions: ['plan', 'manage', 'focus', 'delay', 'finish', 'schedule', 'track', 'waste', 'save', 'start', 'remind', 'balance'],
      objects: ['calendar', 'list', 'notebook', 'timer', 'clock', 'task', 'goal', 'app', 'alarm', 'reminder', 'week'],
    },
  },
  {
    id: 'saving-money',
    title: 'Saving Money',
    category: 'Routines',
    hint: 'Ask about budgets, impulse buys, cash vs card, or goals.',
    exampleStarter: 'What is one simple rule that...',
    conceptGraph: {
      core: ['money', 'save', 'budget', 'spend', 'cost', 'price', 'expensive', 'cheap', 'habit', 'finance', 'income', 'salary'],
      actions: ['save', 'spend', 'budget', 'track', 'earn', 'invest', 'borrow', 'lend', 'waste', 'plan', 'compare', 'avoid'],
      objects: ['wallet', 'bank', 'card', 'cash', 'coin', 'bill', 'receipt', 'account', 'goal', 'coffee', 'rent'],
    },
  },

  // Work (5)
  {
    id: 'remote-work',
    title: 'Remote Work',
    category: 'Work',
    hint: 'Ask about working from home, office distractions, or video calls.',
    exampleStarter: 'Do you feel more focused working...',
    conceptGraph: {
      core: ['remote', 'office', 'work', 'home', 'desk', 'job', 'team', 'meeting', 'commute', 'flexible', 'focus', 'career'],
      actions: ['work', 'call', 'meet', 'focus', 'type', 'manage', 'commute', 'balance', 'collaborate', 'join', 'concentrate'],
      objects: ['laptop', 'chair', 'camera', 'headset', 'screen', 'email', 'slack', 'calendar', 'room', 'wifi', 'coffee'],
    },
  },
  {
    id: 'job-interviews',
    title: 'Job Interviews',
    category: 'Work',
    hint: 'Ask about nerves, preparing answers, dress codes, or first impressions.',
    exampleStarter: 'What question makes you most nervous...',
    conceptGraph: {
      core: ['job', 'interview', 'career', 'cv', 'resume', 'boss', 'manager', 'salary', 'skill', 'experience', 'confidence', 'company'],
      actions: ['prepare', 'answer', 'ask', 'impress', 'practice', 'dress', 'smile', 'hire', 'apply', 'explain', 'negotiate'],
      objects: ['suit', 'shirt', 'question', 'portfolio', 'office', 'chair', 'desk', 'email', 'contract', 'phone', 'degree'],
    },
  },
  {
    id: 'teamwork',
    title: 'Teamwork',
    category: 'Work',
    hint: 'Ask about cooperation, disagreements, leaders, or group projects.',
    exampleStarter: 'What makes a group project run...',
    conceptGraph: {
      core: ['team', 'teamwork', 'group', 'project', 'leader', 'member', 'partner', 'trust', 'communication', 'goal', 'conflict', 'role'],
      actions: ['work', 'share', 'listen', 'help', 'lead', 'agree', 'argue', 'support', 'solve', 'plan', 'delegate', 'trust'],
      objects: ['deadline', 'idea', 'task', 'plan', 'meeting', 'board', 'note', 'office', 'result', 'feedback', 'message'],
    },
  },
  {
    id: 'dream-career',
    title: 'Dream Career',
    category: 'Work',
    hint: 'Ask about passion vs money, future jobs, or inspiring mentors.',
    exampleStarter: 'If money were not an issue...',
    conceptGraph: {
      core: ['career', 'job', 'dream', 'future', 'passion', 'profession', 'skill', 'goal', 'success', 'salary', 'work', 'talent'],
      actions: ['choose', 'build', 'learn', 'study', 'achieve', 'enjoy', 'travel', 'create', 'help', 'switch', 'grow', 'inspire'],
      objects: ['degree', 'company', 'business', 'office', 'doctor', 'engineer', 'teacher', 'artist', 'designer', 'mentor'],
    },
  },
  {
    id: 'customer-service',
    title: 'Customer Service',
    category: 'Work',
    hint: 'Ask about polite staff, complaints, refunds, or restaurant service.',
    exampleStarter: 'How do you usually react when...',
    conceptGraph: {
      core: ['customer', 'service', 'staff', 'polite', 'rude', 'complaint', 'help', 'shop', 'restaurant', 'support', 'review', 'experience'],
      actions: ['help', 'serve', 'wait', 'complain', 'apologize', 'refund', 'solve', 'listen', 'speak', 'tip', 'return', 'rate'],
      objects: ['counter', 'desk', 'receipt', 'bill', 'order', 'phone', 'manager', 'menu', 'email', 'line', 'smile'],
    },
  },

  // Education (5)
  {
    id: 'learning-english',
    title: 'Learning English',
    category: 'Education',
    hint: 'Ask about speaking fear, movies, vocabulary, or accents.',
    exampleStarter: 'Which skill in English feels hardest...',
    conceptGraph: {
      core: ['english', 'language', 'speaking', 'listening', 'writing', 'reading', 'grammar', 'vocabulary', 'accent', 'fluent', 'word', 'practice'],
      actions: ['learn', 'speak', 'listen', 'read', 'write', 'practice', 'memorize', 'pronounce', 'repeat', 'translate', 'improve', 'mistake'],
      objects: ['dictionary', 'book', 'movie', 'podcast', 'flashcard', 'teacher', 'friend', 'class', 'exam', 'app', 'sentence'],
    },
  },
  {
    id: 'exam-stress',
    title: 'Exams & Revision',
    category: 'Education',
    hint: 'Ask about studying late, notes, memory tricks, or staying calm.',
    exampleStarter: 'How do you stay calm the...',
    conceptGraph: {
      core: ['exam', 'test', 'study', 'revision', 'grade', 'score', 'stress', 'nervous', 'memory', 'student', 'school', 'university'],
      actions: ['study', 'revise', 'pass', 'fail', 'memorize', 'focus', 'write', 'prepare', 'sleep', 'review', 'breathe', 'practice'],
      objects: ['book', 'note', 'pen', 'paper', 'desk', 'library', 'clock', 'question', 'answer', 'highlight', 'coffee'],
    },
  },
  {
    id: 'libraries',
    title: 'Libraries & Reading',
    category: 'Education',
    hint: 'Ask about quiet study spots, paper books vs e-books, or borrowing.',
    exampleStarter: 'Do you still prefer reading paper...',
    conceptGraph: {
      core: ['library', 'book', 'reading', 'quiet', 'study', 'story', 'novel', 'author', 'page', 'ebook', 'chapter', 'silence'],
      actions: ['read', 'borrow', 'return', 'study', 'whisper', 'search', 'focus', 'turn', 'sit', 'enjoy', 'finish', 'learn'],
      objects: ['shelf', 'desk', 'lamp', 'card', 'chair', 'glasses', 'bookmark', 'screen', 'notebook', 'pen', 'paper'],
    },
  },
  {
    id: 'favorite-teacher',
    title: 'A Great Teacher',
    category: 'Education',
    hint: 'Ask about teaching styles, patience, classroom memories, or advice.',
    exampleStarter: 'What quality made your favorite teacher...',
    conceptGraph: {
      core: ['teacher', 'school', 'class', 'lesson', 'student', 'subject', 'patience', 'kind', 'strict', 'inspire', 'education', 'mentor'],
      actions: ['teach', 'explain', 'help', 'encourage', 'listen', 'remember', 'inspire', 'ask', 'answer', 'learn', 'grade', 'motivate'],
      objects: ['board', 'desk', 'book', 'exam', 'homework', 'note', 'classroom', 'chair', 'pen', 'grade', 'project'],
    },
  },
  {
    id: 'online-courses',
    title: 'Online Classes',
    category: 'Education',
    hint: 'Ask about videos, discipline, live classes, or learning from home.',
    exampleStarter: 'What is the biggest drawback of...',
    conceptGraph: {
      core: ['online', 'course', 'class', 'lesson', 'video', 'teacher', 'student', 'screen', 'internet', 'flexible', 'focus', 'certificate'],
      actions: ['watch', 'learn', 'join', 'pause', 'mute', 'ask', 'finish', 'practice', 'distract', 'submit', 'study', 'attend'],
      objects: ['laptop', 'phone', 'headset', 'camera', 'mic', 'slide', 'quiz', 'note', 'chat', 'link', 'platform'],
    },
  },

  // Health (5)
  {
    id: 'gym-exercise',
    title: 'Gym & Exercise',
    category: 'Health',
    hint: 'Ask about workouts, running, staying consistent, or sports.',
    exampleStarter: 'What keeps you motivated to exercise...',
    conceptGraph: {
      core: ['gym', 'exercise', 'workout', 'fitness', 'muscle', 'run', 'jog', 'health', 'strong', 'sport', 'training', 'energy'],
      actions: ['lift', 'run', 'stretch', 'train', 'sweat', 'walk', 'cycle', 'swim', 'rest', 'build', 'push', 'motivate'],
      objects: ['weight', 'treadmill', 'shoes', 'bottle', 'water', 'towel', 'mat', 'music', 'bag', 'bench', 'track'],
    },
  },
  {
    id: 'healthy-food',
    title: 'Healthy Eating',
    category: 'Health',
    hint: 'Ask about sugar, fast food, water intake, or balanced diets.',
    exampleStarter: 'How hard is it to avoid...',
    conceptGraph: {
      core: ['healthy', 'food', 'diet', 'vegetable', 'fruit', 'sugar', 'fast', 'salad', 'protein', 'vitamin', 'water', 'nutrition'],
      actions: ['eat', 'drink', 'cook', 'avoid', 'balance', 'choose', 'snack', 'prepare', 'cut', 'feel', 'order', 'replace'],
      objects: ['apple', 'salad', 'burger', 'soda', 'bottle', 'plate', 'bowl', 'nut', 'rice', 'fish', 'egg', 'junk'],
    },
  },
  {
    id: 'doctor-clinic',
    title: 'Doctor & Clinic',
    category: 'Health',
    hint: 'Ask about check-ups, waiting rooms, medicine, or staying well.',
    exampleStarter: 'How often do people in your...',
    conceptGraph: {
      core: ['doctor', 'clinic', 'hospital', 'health', 'sick', 'cold', 'fever', 'checkup', 'medicine', 'patient', 'nurse', 'care'],
      actions: ['visit', 'wait', 'treat', 'rest', 'recover', 'prescribe', 'book', 'feel', 'hurt', 'heal', 'drink', 'check'],
      objects: ['pill', 'prescription', 'thermometer', 'mask', 'bed', 'chair', 'room', 'water', 'tea', 'bandage', 'appointment'],
    },
  },
  {
    id: 'stress-relief',
    title: 'Handling Stress',
    category: 'Health',
    hint: 'Ask about breaks, breathing, walking, or unwinding after hard days.',
    exampleStarter: 'What simple activity helps you calm...',
    conceptGraph: {
      core: ['stress', 'calm', 'relax', 'anxiety', 'mind', 'mood', 'pressure', 'break', 'breath', 'peace', 'balance', 'mental'],
      actions: ['relax', 'breathe', 'walk', 'talk', 'sleep', 'listen', 'pause', 'rest', 'clear', 'laugh', 'meditate', 'unplug'],
      objects: ['music', 'tea', 'park', 'friend', 'journal', 'phone', 'bed', 'bath', 'coffee', 'air', 'nature'],
    },
  },
  {
    id: 'drinking-water',
    title: 'Hydration & Energy',
    category: 'Health',
    hint: 'Ask about water bottles, coffee habits, headaches, or afternoon energy.',
    exampleStarter: 'Do you notice a difference when...',
    conceptGraph: {
      core: ['water', 'hydration', 'drink', 'energy', 'thirst', 'tired', 'headache', 'coffee', 'tea', 'fresh', 'daily', 'health'],
      actions: ['drink', 'carry', 'refill', 'forget', 'sip', 'wake', 'focus', 'feel', 'replace', 'remind', 'pour', 'stay'],
      objects: ['bottle', 'glass', 'cup', 'lemon', 'ice', 'filter', 'mug', 'desk', 'bag', 'tap', 'kitchen'],
    },
  },
];

// Runtime-hydrated 300-topic Academic Schema Map (10 Domains x 3 Ladders x 10 each, 0 KB boot bundle!)
export const VOX_DOMAINS_300 = [
  'Daily Life',
  'Work & Career',
  'Education & Study',
  'Tech & AI',
  'Travel & Culture',
  'Health & Mind',
  'Society & Ethics',
  'Money & Choices',
  'Nature & Climate',
  'Arts & Media',
] as const;

export const LEGACY_DOMAIN_MAP: Record<string, string> = {
  all: 'all',
  'Daily Life': 'Daily Life',
  Routines: 'Daily Life',
  'Food & Dining': 'Daily Life',
  'Work & Study': 'Work & Career',
  'Work & Career': 'Work & Career',
  'Work & Careers': 'Work & Career',
  Work: 'Work & Career',
  'Education & Study': 'Education & Study',
  'Education & Exams': 'Education & Study',
  Education: 'Education & Study',
  'Tech & AI': 'Tech & AI',
  Tech: 'Tech & AI',
  'Travel & Culture': 'Travel & Culture',
  'Travel & Cities': 'Travel & Culture',
  Travel: 'Travel & Culture',
  'Health & Mind': 'Health & Mind',
  'Health & Habits': 'Health & Mind',
  'Health & Sports': 'Health & Mind',
  Health: 'Health & Mind',
  'Society & Ethics': 'Society & Ethics',
  'Society & Debate': 'Society & Ethics',
  'Society & Future': 'Society & Ethics',
  'Money & Choices': 'Money & Choices',
  'Nature & Climate': 'Nature & Climate',
  Nature: 'Nature & Climate',
  'Arts & Media': 'Arts & Media',
  'Culture & Media': 'Arts & Media',
};

export function normalizeTopicDomain(raw?: string | null): string {
  const key = String(raw || '').trim();
  if (!key || key.toLowerCase() === 'all') return 'all';
  return LEGACY_DOMAIN_MAP[key] || 'all';
}

let _packTopics: TopicCard[] | null = null;
const _baseById = new Map<string, TopicCard>(VOX_TOPIC_DECK.map((t) => [t.id, t]));
const _packById = new Map<string, TopicCard>();
const _byDomainLadder = new Map<string, TopicCard[]>();
const _byLadder = new Map<string, TopicCard[]>();
let _topicsLoadPromise: Promise<TopicCard[]> | null = null;

export interface TopicNodeV2Row {
  id: string;
  domainIdx?: number;
  domain?: string;
  category?: string;
  ladder?: 'relaxed' | 'standard' | 'pro';
  title: string;
  angle?: string;
  promptHint?: string;
  hint?: string;
  ideaPrompt?: string;
  cognitiveTask?: TopicCard['cognitiveTask'];
  powerWord?: string;
  helperWords?: [string, string];
  tabooWords?: string[];
  targetWords?: string[];
  starterCue?: string;
  starter?: string;
  beta: number;
  cefr: 'A2' | 'B1' | 'B2' | 'C1';
  hlrFocus: string[];
}

export type SlimTopic500Row = TopicNodeV2Row;

export function registerPackTopics(rows: TopicNodeV2Row[]): void {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const hydrated: TopicCard[] = [];
  _packById.clear();
  _byDomainLadder.clear();
  _byLadder.clear();
  for (const r of rows) {
    const existing = _baseById.get(r.id);
    const resolvedDomain = (normalizeTopicDomain(r.domain || r.category || existing?.category) === 'all'
      ? 'Daily Life'
      : normalizeTopicDomain(r.domain || r.category || existing?.category)) as TopicCard['category'];
    const resolvedAngle = r.angle || r.ideaPrompt || r.promptHint || r.hint || 'Ask a clear, specific question about this topic.';
    const resolvedStarter = r.starterCue || r.starter || existing?.exampleStarter || 'How do you usually think about...';
    const resolvedPower = r.powerWord || r.helperWords?.[0] || r.targetWords?.[0] || existing?.powerWord;
    const resolvedHelpers: [string, string] | undefined =
      Array.isArray(r.helperWords) && r.helperWords.length >= 2
        ? [r.helperWords[0], r.helperWords[1]]
        : Array.isArray(r.targetWords) && r.targetWords.length >= 2
        ? [r.targetWords[0], r.targetWords[1]]
        : undefined;
    const resolvedTargets = resolvedHelpers || (resolvedPower ? [resolvedPower] : existing?.targetWords);
    const resolvedLadder: 'relaxed' | 'standard' | 'pro' =
      r.ladder === 'relaxed' || r.ladder === 'pro' || r.ladder === 'standard'
        ? r.ladder
        : Number(r.beta) >= 0.4
        ? 'pro'
        : Number(r.beta) <= -0.15
        ? 'relaxed'
        : 'standard';

    const card: TopicCard = existing
      ? {
          ...existing,
          domainIdx: r.domainIdx,
          domain: resolvedDomain,
          category: resolvedDomain,
          ladder: resolvedLadder,
          title: r.title || existing.title,
          hint: resolvedAngle,
          angle: resolvedAngle,
          ideaPrompt: resolvedAngle,
          cognitiveTask: r.cognitiveTask,
          powerWord: resolvedPower,
          helperWords: resolvedHelpers,
          tabooWords: Array.isArray(r.tabooWords) ? r.tabooWords : existing.tabooWords,
          targetWords: resolvedTargets,
          starterCue: resolvedStarter,
          exampleStarter: resolvedStarter,
          cefr: r.cefr,
          beta: r.beta,
          hlrFocus: r.hlrFocus,
        }
      : {
          id: r.id,
          domainIdx: r.domainIdx,
          domain: resolvedDomain,
          category: resolvedDomain,
          ladder: resolvedLadder,
          title: r.title,
          hint: resolvedAngle,
          angle: resolvedAngle,
          ideaPrompt: resolvedAngle,
          cognitiveTask: r.cognitiveTask,
          powerWord: resolvedPower,
          helperWords: resolvedHelpers,
          tabooWords: Array.isArray(r.tabooWords) ? r.tabooWords : undefined,
          targetWords: resolvedTargets,
          starterCue: resolvedStarter,
          exampleStarter: resolvedStarter,
          cefr: r.cefr,
          beta: r.beta,
          hlrFocus: r.hlrFocus,
          conceptGraph: {
            core: r.title.toLowerCase().split(/\s+/).filter((w) => w.length >= 3),
            actions: ['think', 'like', 'prefer', 'use', 'feel', 'plan', 'spend', 'try'],
            objects: ['time', 'life', 'day', 'people', 'way', 'idea'],
          },
        };
    hydrated.push(card);
    _packById.set(r.id, card);
    const dlKey = `${resolvedDomain}::${resolvedLadder}`;
    const dlArr = _byDomainLadder.get(dlKey);
    if (dlArr) dlArr.push(card);
    else _byDomainLadder.set(dlKey, [card]);
    const lArr = _byLadder.get(resolvedLadder);
    if (lArr) lArr.push(card);
    else _byLadder.set(resolvedLadder, [card]);
  }
  _packTopics = hydrated;
}

/**
 * Lazy-loads public/packs/topics-300.json (300 Academic Topics across 10 Domains x 3 Ladders)
 * once into memory with 0 KB added to the boot bundle.
 * Keeps `loadTopics150Lazy` and `loadTopics500Lazy` aliases for backward compatibility.
 */
export async function loadTopics300Lazy(): Promise<TopicCard[]> {
  if (_packTopics && _packTopics.length >= 150) return _packTopics;
  if (_topicsLoadPromise) return _topicsLoadPromise;
  if (typeof fetch === 'undefined') return VOX_TOPIC_DECK;

  _topicsLoadPromise = (async () => {
    try {
      const resp = await fetch('./packs/topics-300.json');
      if (resp.ok) {
        const rows = (await resp.json()) as TopicNodeV2Row[];
        if (Array.isArray(rows) && rows.length >= 44) {
          registerPackTopics(rows);
          return _packTopics || VOX_TOPIC_DECK;
        }
      }
      const fallbackResp = await fetch('./packs/topics-150.json');
      if (fallbackResp.ok) {
        const rows = (await fallbackResp.json()) as TopicNodeV2Row[];
        if (Array.isArray(rows) && rows.length >= 44) {
          registerPackTopics(rows);
          return _packTopics || VOX_TOPIC_DECK;
        }
      }
      return VOX_TOPIC_DECK;
    } catch {
      return VOX_TOPIC_DECK;
    } finally {
      _topicsLoadPromise = null;
    }
  })();

  return _topicsLoadPromise;
}

export const loadTopics150Lazy = loadTopics300Lazy;
export const loadTopics500Lazy = loadTopics300Lazy;

export function buildCustomTopicCard(
  customIdeaRaw: string,
  ladder: 'relaxed' | 'standard' | 'pro' = 'standard'
): TopicCard {
  const clean = String(customIdeaRaw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  const words = clean
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  const shortTitle = clean.length > 34 ? `${clean.slice(0, 31)}...` : clean || 'Custom Topic';
  const angleText = clean.length > 58 ? `${clean.slice(0, 55)}...` : clean;
  return {
    id: `custom-${words.slice(0, 3).join('-') || 'idea'}`,
    domain: 'Society & Ethics',
    category: 'Society & Ethics',
    ladder,
    title: shortTitle,
    hint: angleText,
    angle: angleText,
    ideaPrompt: angleText,
    // Keep custom ideas clean: no synthetic powerWord or empty helper chips
    tabooWords: words.length >= 2 ? [words[0], words[1]] : words.length === 1 ? [words[0], 'good'] : ['good', 'very'],
    starterCue: 'Why do you think this matters...',
    exampleStarter: 'Why do you think this matters...',
    cefr: ladder === 'pro' ? 'B2' : ladder === 'relaxed' ? 'A2' : 'B1',
    beta: ladder === 'pro' ? 0.55 : ladder === 'relaxed' ? -0.35 : 0.1,
    hlrFocus: ['question_format'],
    isCustomIdea: true,
    conceptGraph: {
      core: words,
      actions: ['think', 'prefer', 'choose', 'agree', 'compare'],
      objects: ['idea', 'people', 'life', 'choice'],
    },
  };
}

export function getActiveTopicPool(
  category?: string,
  ladder?: 'relaxed' | 'standard' | 'pro'
): TopicCard[] {
  const hasPack = Boolean(_packTopics && _packTopics.length >= 44);
  const normDomain = normalizeTopicDomain(category);

  if (hasPack) {
    if (normDomain !== 'all' && ladder) {
      const cell = _byDomainLadder.get(`${normDomain}::${ladder}`);
      if (cell && cell.length > 0) return cell;
    }
    if (normDomain === 'all' && ladder) {
      const byL = _byLadder.get(ladder);
      if (byL && byL.length > 0) return byL;
    }
    if (normDomain !== 'all') {
      const filtered = _packTopics!.filter((t) => normalizeTopicDomain(t.domain || t.category) === normDomain);
      if (filtered.length > 0) return filtered;
    }
    return _packTopics!;
  }

  if (normDomain !== 'all') {
    const filtered = VOX_TOPIC_DECK.filter((t) => normalizeTopicDomain(t.category) === normDomain);
    if (filtered.length > 0) return filtered;
  }
  return VOX_TOPIC_DECK;
}

export function drawSeededTopicDeck(
  seed: number,
  category?: string,
  ladder?: 'relaxed' | 'standard' | 'pro'
): TopicCard[] {
  const rng = createSeededRng((seed ^ 0x564f5844) >>> 0);
  return seededShuffle(getActiveTopicPool(category, ladder), rng);
}

export function pickRoundTopic(
  seed: number,
  roundIndex = 0,
  category?: string,
  ladder?: 'relaxed' | 'standard' | 'pro'
): TopicCard {
  const deck = drawSeededTopicDeck(seed, category, ladder);
  const idx = ((roundIndex % deck.length) + deck.length) % deck.length;
  return deck[idx];
}

const _ephemeralById = new Map<string, TopicCard>();

const KEEP_UPPER_WORDS = new Set(['ai', 'vr', 'id', 'uk', 'us', 'tv', 'stem', 'fire', 'bnpl']);

function formatTopicPhraseForQuestion(rawTitle: string): string {
  const cleaned = String(rawTitle || '')
    .replace(/[?.!]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'this topic';
  return cleaned
    .split(' ')
    .map((w) => {
      const bare = w.toLowerCase().replace(/[^a-z]/g, '');
      if (KEEP_UPPER_WORDS.has(bare)) return w.toUpperCase();
      return w.toLowerCase();
    })
    .join(' ');
}

/**
 * Deterministic Canonical Backup Question (0 tokens, zero topics-300 bloat).
 * Guarantees a complete, grammatically valid English question ending in "?"
 * calibrated to topic.title + cognitiveTask + ladder (NEVER an imperative starterCue).
 */
export function getCanonicalBackupQuestion(
  topic: TopicCard,
  ladder?: 'relaxed' | 'standard' | 'pro'
): string {
  const effectiveLadder = ladder || topic?.ladder || 'standard';
  const cue = String(topic?.starterCue || topic?.exampleStarter || '')
    .replace(/\s+/g, ' ')
    .trim();
  const isCleanFullQuestion =
    cue.endsWith('?') &&
    !cue.includes('...') &&
    !/^ask\b/i.test(cue) &&
    cue.length >= 18 &&
    cue.length <= 120 &&
    /^(what|when|where|who|which|why|how|do|does|did|is|are|was|were|can|could|will|would|should|have|has)\b/i.test(
      cue
    );
  if (isCleanFullQuestion) return cue;

  const phrase = formatTopicPhraseForQuestion(topic?.title || 'this topic');
  const task = topic?.cognitiveTask || 'reason';

  if (effectiveLadder === 'relaxed') {
    if (task === 'habit' || task === 'preference') {
      return `How do you usually feel about ${phrase} in your daily life?`;
    }
    return `What do you think about ${phrase}, and why?`;
  }
  if (effectiveLadder === 'pro') {
    if (task === 'tradeoff' || task === 'policy') {
      return `What long-term tradeoffs should society weigh regarding ${phrase}?`;
    }
    if (task === 'compare') {
      return `How should we balance competing perspectives on ${phrase}?`;
    }
    return `To what extent does ${phrase} shape long-term outcomes for society?`;
  }
  if (task === 'compare' || task === 'tradeoff') {
    return `What are the main advantages and challenges of ${phrase} today?`;
  }
  if (task === 'policy') {
    return `How should communities approach ${phrase} over the next few years?`;
  }
  return `How does ${phrase} affect everyday life, and why does it matter?`;
}

/**
 * Registers ephemeral room-scoped custom debate nodes (id: "cst_<roomCode>_r<idx>").
 * Strictly isolated from the global 300-topic catalog (zero zombie topics).
 */
export function registerEphemeralTopics(nodes?: Array<Partial<TopicCard>> | null): void {
  _ephemeralById.clear();
  if (!Array.isArray(nodes)) return;
  for (const raw of nodes) {
    if (!raw || typeof raw !== 'object' || !raw.id) continue;
    const id = String(raw.id);
    const title = String(raw.title || 'Custom Debate');
    const angle = String(raw.angle || raw.ideaPrompt || raw.hint || '').trim();
    const starterCue = String(raw.starterCue || raw.exampleStarter || 'Why do you think this matters?').trim();
    const categoryLabel = String(raw.category || raw.domain || 'Custom') as TopicCard['category'];
    const coreFallback = title
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const card: TopicCard = {
      id,
      domain: (raw.domain || 'Custom') as TopicCard['domain'],
      category: categoryLabel,
      ladder: raw.ladder === 'relaxed' || raw.ladder === 'pro' ? raw.ladder : 'standard',
      title,
      hint: angle,
      angle,
      ideaPrompt: angle,
      cognitiveTask: raw.cognitiveTask,
      powerWord: typeof raw.powerWord === 'string' && raw.powerWord ? raw.powerWord : undefined,
      helperWords:
        Array.isArray(raw.helperWords) && raw.helperWords.length >= 2
          ? [String(raw.helperWords[0]), String(raw.helperWords[1])]
          : undefined,
      tabooWords: Array.isArray(raw.tabooWords) ? raw.tabooWords.map(String) : undefined,
      targetWords: Array.isArray(raw.targetWords)
        ? raw.targetWords.map(String)
        : Array.isArray(raw.helperWords)
        ? raw.helperWords.map(String)
        : undefined,
      starterCue,
      exampleStarter: starterCue,
      cefr: raw.cefr,
      beta: Number.isFinite(Number(raw.beta)) ? Number(raw.beta) : 0.1,
      hlrFocus: Array.isArray(raw.hlrFocus) ? raw.hlrFocus : ['question_format'],
      isCustomIdea: true,
      conceptGraph: raw.conceptGraph || {
        core: coreFallback,
        actions: ['think', 'prefer', 'compare', 'explain'],
        objects: ['idea', 'people', 'choice', 'impact'],
      },
    };
    _ephemeralById.set(id, card);
  }
}

export function clearEphemeralTopics(): void {
  _ephemeralById.clear();
}

export function getTopicById(topicId: string): TopicCard | undefined {
  return _ephemeralById.get(topicId) || _packById.get(topicId) || _baseById.get(topicId);
}

export function pickFirstAskerUserId(seed: number, participantUserIds: string[]): string {
  const sorted = Array.from(new Set(participantUserIds.filter(Boolean))).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return sorted[0];
  const rng = createSeededRng((seed ^ 0x434f494e) >>> 0);
  return sorted[rng() < 0.5 ? 0 : 1];
}
