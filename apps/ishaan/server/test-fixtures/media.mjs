import { crc32, deflateSync } from "node:zlib";

const pngChunk = (type, bytes) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  const payload = Buffer.concat([Buffer.from(type, "ascii"), bytes]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(payload));
  return Buffer.concat([size, payload, checksum]);
};

export function fictionalPhoto(color = 100) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("tEXt", Buffer.from("Comment\x00fictional-private-image-metadata")),
    pngChunk("IDAT", deflateSync(Buffer.from([0, color, 160, 200, color, 80, 30]))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function fictionalBiodata(lines = ["Candidate name: Sample Candidate", "Education: Architecture"]) {
  const escape = (value) => value.replace(/([\\()])/g, "\\$1");
  const text = lines.map((line, i) => `${i ? "T* " : ""}(${escape(line)}) Tj`).join("\n");
  const content = lines.length ? `BT /F1 13 Tf 42 790 Td 24 TL\n${text}\nET` : "42 690 160 90 re f";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  const size = objects.length + 1;
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Root 1 0 R /Size ${size} >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}
