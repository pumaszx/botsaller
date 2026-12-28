const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');

class qrGenerator {
    constructor(options = {}) {
        this.imagePath = options.imagePath || path.join(__dirname, 'aaaaa.png');
    }

    async generate(data) {
        try {
            // High error correction keeps the Pix readable even with the small brand mark.
            let buffer = await QRCode.toBuffer(String(data), {
                type: 'png',
                width: 560,
                margin: 3,
                errorCorrectionLevel: 'H',
                color: { dark: '#111111', light: '#FFFFFF' }
            });

            // Add a modest centered logo on a white backing; fall back to a clean QR if Jimp/logo is unavailable.
            try {
                let Jimp = null;
                try { Jimp = require('jimp'); } catch (_) {}
                if (Jimp && fs.existsSync(this.imagePath)) {
                    const qrImage = await Jimp.read(buffer);
                    const logo = await Jimp.read(this.imagePath);
                    const logoSize = Math.round(qrImage.bitmap.width * 0.19);
                    logo.resize(logoSize, logoSize);
                    const padding = Math.round(logoSize * 0.16);
                    const backingSize = logoSize + padding * 2;
                    const backing = await new Jimp({ width: backingSize, height: backingSize, color: 0xFFFFFFFF });
                    const x = Math.round((qrImage.bitmap.width - backingSize) / 2);
                    const y = Math.round((qrImage.bitmap.height - backingSize) / 2);
                    qrImage.composite(backing, x, y);
                    qrImage.composite(logo, x + padding, y + padding);
                    if (typeof qrImage.getBufferAsync === 'function') {
                        buffer = await qrImage.getBufferAsync(Jimp.MIME_PNG);
                    } else {
                        buffer = await qrImage.getBuffer('image/png');
                    }
                }
            } catch (logoError) {
                // A decorative logo must never prevent a customer from receiving a valid Pix QR.
            }

            return { status: 'success', response: buffer.toString('base64') };
        } catch (error) {
            return { status: 'error', response: error };
        }
    }
}

module.exports.qrGenerator = qrGenerator;
