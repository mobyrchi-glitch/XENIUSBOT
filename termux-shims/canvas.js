module.exports = {
  createCanvas(width = 512, height = 512) {
    return {
      width,
      height,
      getContext() {
        return {
          fillStyle: '#090516',
          strokeStyle: '#8B5CF6',
          font: '20px sans-serif',
          fillRect() {},
          strokeRect() {},
          clearRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          arc() {},
          fill() {},
          stroke() {},
          fillText() {},
          drawImage() {},
          save() {},
          restore() {}
        };
      },
      toBuffer() {
        return Buffer.alloc(0);
      }
    };
  },
  loadImage: async () => ({ width: 512, height: 512 }),
  registerFont() {}
};
