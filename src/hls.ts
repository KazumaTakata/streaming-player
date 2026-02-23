import muxjs from "mux.js";

const transmuxer = new muxjs.mp4.Transmuxer();

type MasterPlaylist = {
  codec: string;
  playlistUrl: string;
};

const parseMasterPlaylist = (playlistText: string): MasterPlaylist => {
  return {
    codec: "avc1.4d401e,mp4a.40.2",
    playlistUrl: "/hls/playlist.m3u8",
  };
};

type Segments = string[];

const parsePlayList = (playlistText: string): Segments => {
  return playlistText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
};

const fetchPlayListAndSegment = async (): Promise<{
  masterPlaylist: MasterPlaylist;
  segments: Segments;
}> => {
  const masterPlaylistResponse = await fetch("/hls/master.m3u8");
  const masterPlaylistText = await masterPlaylistResponse.text();
  const masterPlaylist = parseMasterPlaylist(masterPlaylistText);

  const playlistResponse = await fetch(masterPlaylist.playlistUrl);
  const playlistText = await playlistResponse.text();
  const segments = parsePlayList(playlistText);
  return { masterPlaylist, segments };
};

const genMediaSource = async () => {
  const mediaSource = new MediaSource();
  const video = document.getElementById("video") as HTMLVideoElement;

  if (video === null) {
    console.warn("video element not found");
    return;
  }

  video.src = URL.createObjectURL(mediaSource);
};

const fetchSegmentData = async (url: string): Promise<Uint8Array> => {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
};

const transmuxSegment = (
  data: Uint8Array,
): Promise<{ initSegment: Uint8Array; data: Uint8Array }> =>
  new Promise((resolve) => {
    transmuxer.on("data", (segment: any) => {
      resolve(segment);
      transmuxer.off("data");
    });
    transmuxer.push(data);
    transmuxer.flush();
  });

const appendFirstSegment = async (
  sourceBuffer: SourceBuffer,
  segment: string,
) => {
  const raw = await fetchSegmentData(segment);
  const { initSegment, data } = await transmuxSegment(raw);

  const combined = new Uint8Array(initSegment.byteLength + data.byteLength);
  combined.set(initSegment, 0);
  combined.set(data, initSegment.byteLength);

  console.log(muxjs.mp4.tools.inspect(combined));
  sourceBuffer.appendBuffer(combined);
};

const appendNextSegment = (
  sourceBuffer: SourceBuffer,
  data: Uint8Array<ArrayBuffer>,
) =>
  new Promise<void>((resolve) => {
    sourceBuffer.addEventListener("updateend", () => resolve(), { once: true });
    sourceBuffer.appendBuffer(data);
  });

const appendAllSegments = async (
  mediaSource: MediaSource,
  video: HTMLVideoElement,
  mime: string,
  segments: Segments,
) => {
  if (segments.length === 0) return;

  URL.revokeObjectURL(video.src);
  const sourceBuffer = mediaSource.addSourceBuffer(mime);

  const [first, ...rest] = segments;

  await new Promise<void>((resolve) => {
    sourceBuffer.addEventListener("updateend", () => resolve(), { once: true });
    appendFirstSegment(sourceBuffer, first);
  });

  for (const segment of rest) {
    const raw = await fetchSegmentData(segment);
    const { data } = await transmuxSegment(raw);
    await appendNextSegment(sourceBuffer, new Uint8Array(data));
  }

  mediaSource.endOfStream();
};
