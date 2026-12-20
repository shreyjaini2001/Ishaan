import { formatHeight } from "./display.mjs";

export function exampleBiodata(profile) {
  const clean = (v) =>
    String(v ?? "Unknown")
      .replace(/[^\x20-\x7E]/g, " ")
      .replace(/([\\()])/g, "\\$1");
  const lines = [
    "ISHAAN - FICTIONAL DEMO BIODATA",
    "For interface review only. Not an actual matrimonial profile.",
    "",
    `Name: ${profile.name}`,
    `Ishaan ID: ${profile.id}`,
    `Date of birth: ${profile.dob}`,
    `Height: ${formatHeight(profile.height, "en")}`,
    `City: ${profile.city}`,
    `Education: ${profile.education}`,
    `Occupation: ${profile.job}`,
    `Marital status: ${profile.marital}`,
    `Father: ${profile.father}`,
    `Mother: ${profile.mother}`,
    `Parivaar: ${profile.family}`,
    "",
    "All people and contact details in this PDF are fictional.",
    "Family relationships in the preview are demonstration records.",
  ];
  const content = `BT /F1 12 Tf 50 790 Td 22 TL ${lines.map((line, i) => `${i ? "T* " : ""}(${clean(line)}) Tj`).join("\n")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n",
    offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  return (
    pdf +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  );
}
