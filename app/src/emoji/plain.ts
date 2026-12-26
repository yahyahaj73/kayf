import type Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

const set = (s: string) => s.split(' ');

/** The phone's own emoji, by kind. */
export const PLAIN: { key: string; label: string; icon: ComponentProps<typeof Ionicons>['name']; list: string[] }[] = [
  {
    key: 'faces',
    label: 'وجوه',
    icon: 'happy-outline',
    list: set(
      '😀 😃 😄 😁 😆 😅 😂 🤣 🥲 ☺️ 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 🤑 🤠 😈 👿 👹 👺 🤡 💩 👻 💀 👽 👾 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾',
    ),
  },
  {
    key: 'hands',
    label: 'يدين وناس',
    icon: 'hand-left-outline',
    list: set(
      '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 👂 👃 👀 👁️ 👅 👄 👶 🧒 👦 👧 🧑 👨 👩 🧔 👴 👵 🧕 👳 👮 👷 🤵 👰 🤰 👼 🦸 🧙 🧚 🙍 🙎 🙅 🙆 💁 🙋 🧏 🙇 🤦 🤷 💃 🕺 🚶 🏃 👫 👪 👣',
    ),
  },
  {
    key: 'hearts',
    label: 'قلوب ورموز',
    icon: 'heart-outline',
    list: set(
      '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💋 💯 💢 💥 💫 💦 💨 🔥 ✨ ⭐ 🌟 ⚡ 🎉 🎊 💤 💬 💭 ❗ ❓ ‼️ ⁉️ ✅ ❌ ⭕ 🚫 ⛔ ➕ ➖ ♾️ ⚠️ 🔔 🔕 🎵 🎶 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🔺 🔻 🔸 🔹 ☪️ 🕋 🕌 📿 ♻️ 🔱 🆗 🆕 🆒 🆓 🔝',
    ),
  },
  {
    key: 'nature',
    label: 'حيوانات وطبيعة',
    icon: 'leaf-outline',
    list: set(
      '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐴 🦄 🐝 🦋 🐌 🐞 🐜 🕷️ 🦂 🐢 🐍 🦎 🐙 🦀 🐠 🐬 🐳 🦈 🐊 🐅 🦓 🐘 🐪 🐫 🦒 🐎 🐑 🐐 🦌 🐕 🐈 🐇 🦔 🐾 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🍃 🍂 🍁 🍄 💐 🌷 🌹 🥀 🌺 🌸 🌼 🌻 🌞 🌝 🌚 🌙 🌍 ☀️ ⛅ ☁️ 🌧️ ⛈️ 🌩️ ❄️ ☃️ 💧 🌊 🌈 🌪️',
    ),
  },
  {
    key: 'food',
    label: 'أكل وشرب',
    icon: 'cafe-outline',
    list: set(
      '☕ 🍵 🧃 🥤 🧋 💧 🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🍞 🥖 🧀 🥚 🍳 🥞 🧇 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🥙 🧆 🌮 🌯 🥗 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍚 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🥜 🌰 🍯 🥛 🍽️ 🍴 🥄',
    ),
  },
  {
    key: 'things',
    label: 'أنشطة وأشياء',
    icon: 'football-outline',
    list: set(
      '⚽ 🏀 🏈 ⚾ 🎾 🏐 🎱 🏓 🏸 🥅 🥊 🥋 🎣 🎽 🛹 ⛸️ 🏋️ 🤼 🤸 🏊 🚴 🏆 🥇 🥈 🥉 🏅 🎫 🎭 🎨 🎬 🎤 🎧 🎹 🥁 🎷 🎺 🎸 🎻 🎲 ♟️ 🎯 🎳 🎮 🧩 🎁 🎈 🎀 👑 💍 💎 👓 🕶️ 👕 👖 👗 👟 👠 🎒 💼 ⌚ 📱 💻 ⌨️ 🖨️ 📷 📹 📺 📻 ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 💸 💵 💰 💳 🧾 🔧 🔨 🔑 🔒 🔓 🚪 🛏️ 🛒 🎓 📚 📖 📝 ✏️ 📌 📎 ✂️ 📅 📈 📉 📦 ✉️ 📞 🔍 💊 💉 🩺',
    ),
  },
  {
    key: 'places',
    label: 'سفر وأماكن',
    icon: 'airplane-outline',
    list: set(
      '🚗 🚕 🚙 🚌 🏎️ 🚓 🚑 🚒 🚚 🚜 🏍️ 🛵 🚲 🛴 🚨 🚦 ⛽ 🚢 ⛵ 🚤 ✈️ 🛫 🛬 🚁 🚀 🛸 🚉 🚄 🚇 🏠 🏡 🏢 🏥 🏦 🏨 🏪 🏫 🏭 🏰 🗼 🗽 ⛲ ⛺ 🏖️ 🏝️ 🏜️ 🌋 ⛰️ 🌅 🌄 🌇 🌆 🌃 🌉 🎡 🎢 🎠 🗺️ 🧭 🧳',
    ),
  },
  {
    key: 'flags',
    label: 'أعلام',
    icon: 'flag-outline',
    list: set(
      '🏁 🚩 🏳️ 🏴 🇸🇦 🇦🇪 🇰🇼 🇶🇦 🇧🇭 🇴🇲 🇾🇪 🇪🇬 🇯🇴 🇵🇸 🇱🇧 🇸🇾 🇮🇶 🇸🇩 🇱🇾 🇹🇳 🇩🇿 🇲🇦 🇲🇷 🇸🇴 🇩🇯 🇰🇲 🇹🇷 🇮🇷 🇵🇰 🇮🇳 🇧🇩 🇮🇩 🇲🇾 🇵🇭 🇹🇭 🇨🇳 🇯🇵 🇰🇷 🇺🇸 🇨🇦 🇲🇽 🇧🇷 🇦🇷 🇬🇧 🇫🇷 🇩🇪 🇮🇹 🇪🇸 🇵🇹 🇳🇱 🇧🇪 🇨🇭 🇦🇹 🇸🇪 🇳🇴 🇩🇰 🇬🇷 🇷🇺 🇺🇦 🇵🇱 🇦🇺 🇳🇿 🇿🇦 🇳🇬 🇰🇪 🇪🇹 🇸🇳',
    ),
  },
];

/** On a message, one tap away. */
export const QUICK = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'];
