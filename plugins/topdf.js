import { PDFDocument, PageSizes } from "pdf-lib";
import sharp from "sharp";
import { unwrapMessage } from "zapo-js";
import { print } from "../lib/log.js";

const PAGE_MARGIN = 24;

async function imageToPdf(buffer) {
  const source = sharp(buffer).autoOrient().toColourspace("srgb");
  const { format } = await source.metadata();
  const pdf = await PDFDocument.create();
  const image =
    format === "jpeg"
      ? await pdf.embedJpg(await source.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer())
      : await pdf.embedPng(await source.png().toBuffer());

  const [portraitWidth, portraitHeight] = PageSizes.A4;
  const [pageWidth, pageHeight] =
    image.width > image.height ? [portraitHeight, portraitWidth] : [portraitWidth, portraitHeight];
  const page = pdf.addPage([pageWidth, pageHeight]);
  const size = image.scaleToFit(pageWidth - PAGE_MARGIN * 2, pageHeight - PAGE_MARGIN * 2);
  page.drawImage(image, {
    x: (pageWidth - size.width) / 2,
    y: (pageHeight - size.height) / 2,
    ...size,
  });
  return Buffer.from(await pdf.save());
}

export default {
  name: "topdf",
  description: "Convert an image to a single-page PDF",
  usage: "Reply to a photo or image file with .topdf",
  category: "Media",
  execute: async ({ sock, msg, chatID, quotedMessage }) => {
    const { imageMessage, documentMessage } = unwrapMessage(quotedMessage ?? {});
    let source;
    if (imageMessage) {
      source = { imageMessage };
    } else if (documentMessage?.mimetype?.toLowerCase().startsWith("image/")) {
      source = { documentMessage };
    } else {
      return sock.sendMessage(chatID, { text: "Reply to a photo or image file with .topdf." });
    }

    try {
      const image = await sock.downloadBuffer(source);
      const document = await imageToPdf(image);
      await sock.sendMessage(chatID, { document, mimetype: "application/pdf", fileName: "photo.pdf" }, { quoted: msg });
    } catch (error) {
      print("error", "Image to PDF conversion failed", error);
      await sock.sendMessage(chatID, { text: "Could not convert that image to PDF." });
    }
  },
};
