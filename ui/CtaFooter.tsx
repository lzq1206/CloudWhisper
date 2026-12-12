import React, { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Pause, Play } from "lucide-react";

export default function CtaFooter() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const url = "media/orbit.m3u8";
    let dispose = () => {},
      closed = false;
    const fail = () => {
      setAvailable(false);
      video.style.opacity = "0";
    };
    async function load() {
      if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = url;
      else {
        const { default: Hls } = await import("hls.js/light");
        if (closed || !Hls.isSupported()) return;
        const hls = new Hls({ maxBufferLength: 12 });
        dispose = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_, event) => {
          if (event.fatal) fail();
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      }
    }
    video.muted = true;
    let resume = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && !video.paused) {
        resume = true;
        video.pause();
      } else if (entry.isIntersecting && resume) {
        resume = false;
        video.play().catch(() => {});
      }
    });
    observer.observe(video);
    load().catch(fail);
    return () => {
      closed = true;
      observer.disconnect();
      dispose();
      video.removeAttribute("src");
      video.load();
    };
  }, []);
  return (
    <section
      className="relative py-32 px-6 md:px-16 lg:px-24 text-center overflow-hidden text-white font-body"
      aria-label="云图工具与项目链接"
    >
      <video
        ref={videoRef}
        className="absolute inset-0 w-full h-full object-cover z-0"
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
        onCanPlay={() => setAvailable(true)}
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <div className="absolute top-0 left-0 right-0 z-[1] h-[200px] pointer-events-none bg-gradient-to-b from-black to-transparent" />
      <div className="absolute bottom-0 left-0 right-0 z-[1] h-[200px] pointer-events-none bg-gradient-to-t from-black to-transparent" />
      <div className="relative z-10">
        <h2 className="text-5xl md:text-6xl lg:text-7xl font-heading italic font-normal tracking-tight leading-[0.85] max-w-3xl mx-auto mb-4">
          CloudWhisper
        </h2>
        <p
          id="accessNote"
          className="text-white/80 font-light text-sm md:text-base max-w-xl mx-auto mb-8"
        >
          保存本次云图，离线回看过去 48 小时，查看未来 7 天的预报。
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 md:gap-6">
          <a
            href="#top"
            id="returnLive"
            className="liquid-glass-strong rounded-full px-5 md:px-6 py-3 text-sm font-medium text-white flex items-center gap-2 hover:bg-white/10 transition-colors"
          >
            回到最新实况
            <ArrowUpRight size={20} />
          </a>
          <a
            href="offline.html"
            download="CloudWhisper.html"
            id="download"
            className="bg-white text-black rounded-full px-5 md:px-6 py-3 text-sm font-medium flex items-center gap-2 hover:bg-white/90 transition-colors"
          >
            下载离线版
            <ArrowUpRight size={16} />
          </a>
        </div>
        <div className="footerBar mt-32 pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs font-light text-white/60">
          <span>© 2026 CloudWhisper</span>
          <div className="flex items-center gap-6">
            <button id="sources">数据来源</button>
            <button id="method">检验方法</button>
            <a
              href="https://github.com/lzq1206/CloudWhisper"
              className="flex items-center gap-1"
            >
              GitHub <ArrowUpRight size={14} />
            </a>
            {available && (
              <button
                aria-label={playing ? "暂停背景视频" : "播放背景视频"}
                onClick={() =>
                  playing
                    ? videoRef.current?.pause()
                    : videoRef.current?.play().catch(() => {})
                }
              >
                {playing ? <Pause size={15} /> : <Play size={15} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
