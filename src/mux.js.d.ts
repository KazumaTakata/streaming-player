declare module "mux.js" {
  const mp4: {
    Transmuxer: new () => {
      on(event: string, callback: (data: any) => void): void;
      off(event: string): void;
      push(data: Uint8Array): void;
      flush(): void;
    };
    tools: {
      inspect(data: Uint8Array): any;
    };
  };
  export default { mp4 };
}
