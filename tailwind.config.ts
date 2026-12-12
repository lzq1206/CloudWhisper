export default {
  content: ["./ui/CtaFooter.tsx"],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      fontFamily: {
        heading: ["'Instrument Serif'", "serif"],
        body: ["'Barlow'", "'PingFang SC'", "'Microsoft YaHei'", "sans-serif"],
      },
    },
  },
};
