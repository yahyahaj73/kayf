/** Arabic text for react-native-webrtc's «sharing the screen» notification. */
const { withStringsXml, AndroidConfig } = require('expo/config-plugins');

const TEXT = {
  ongoing_notification_channel_name: 'مشاركة الشاشة',
  media_projection_notification_title: 'كيف',
  media_projection_notification_text: 'أنت تشارك شاشتك في المكالمة',
};

module.exports = (config) =>
  withStringsXml(config, (c) => {
    c.modResults = AndroidConfig.Strings.setStringItem(
      Object.entries(TEXT).map(([name, _]) => ({ $: { name }, _ })),
      c.modResults,
    );
    return c;
  });
