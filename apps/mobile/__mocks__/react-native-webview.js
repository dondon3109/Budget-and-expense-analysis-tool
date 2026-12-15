// Jest uses this automatically for every suite: the real WebView needs its native view. The stand-in
// records each injected script and exposes its props, so a suite can play the page's messages.
const React = require("react");
const { View } = require("react-native");

const injected = [];
let lastProps = null;

const WebView = React.forwardRef(function WebView(props, ref) {
  lastProps = props;
  React.useImperativeHandle(ref, () => ({
    injectJavaScript: (script) => injected.push(script),
  }));
  return React.createElement(View, { testID: "pet-webview" });
});

module.exports = {
  WebView,
  default: WebView,
  __webView: {
    injected,
    props: () => lastProps,
    reset: () => {
      injected.length = 0;
      lastProps = null;
    },
  },
};
