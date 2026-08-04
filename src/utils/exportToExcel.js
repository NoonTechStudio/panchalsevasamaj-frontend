// src/utils/exportToExcel.js
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import i18n from "../i18n.js";
import { tv } from "./translateValue.js";

const t = (key) => i18n.t(key);

/**
 * How family data is stored in MongoDB vs. what the registration form calls it.
 * The form labels on the left are stored in the generic address schema fields on
 * the right, so every reader (export, list, form) must use the same mapping:
 *
 *   Branch          -> correspondenceAddress.area   (and homeAddress.area)
 *   Village         -> correspondenceAddress.locality
 *   Taluka          -> correspondenceAddress.state
 *   District        -> correspondenceAddress.city
 *   Postal Address  -> correspondenceAddress.landmark
 *   Home Address    -> homeAddress.street
 *   Office Address  -> headOfFamily.officeAddress.street
 */
const readFamily = (family) => ({
  familyId:
    family.familyId ||
    (family.serialNumber
      ? `FAM-${String(family.serialNumber).padStart(3, "0")}`
      : ""),
  memberNo: family.formFiller?.memberNo || family.serialNumber || "",
  headName: family.headOfFamily?.fullName || "",
  occupation: family.headOfFamily?.occupation || "",
  mobile: family.contact?.mobile || "",
  alternateMobile: family.contact?.alternateMobile || "",
  officePhone: family.contact?.officePhone || "",
  phone: family.contact?.emergencyContact || "",
  email: family.contact?.email || "",
  homeAddress: family.homeAddress?.street || "",
  homeArea:
    family.homeAddress?.area || family.correspondenceAddress?.area || "",
  homeCity: family.homeAddress?.city || "",
  homePincode: family.homeAddress?.pincode || "",
  officeAddress: family.headOfFamily?.officeAddress?.street || "",
  branch: family.correspondenceAddress?.area || family.homeAddress?.area || "",
  village: family.correspondenceAddress?.locality || "",
  taluka: family.correspondenceAddress?.state || "",
  district: family.correspondenceAddress?.city || "",
  postalAddress: family.correspondenceAddress?.landmark || "",
  corrPincode: family.correspondenceAddress?.pincode || "",
  corrPhone: family.correspondenceAddress?.phone || "",
  nativePlace: family.nativePlace || family.members?.[0]?.nativePlace || "",
  formFillerName: family.formFiller?.name || "",
  formFillerDate: family.formFiller?.date || "",
  members: family.members || [],
});

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (isNaN(date.getTime())) return typeof value === "string" ? value : "";
  return date.toLocaleDateString("en-IN");
};

const calculateAge = (dateOfBirth) => {
  if (!dateOfBirth) return "";
  const birthDate = new Date(dateOfBirth);
  if (isNaN(birthDate.getTime())) return "";
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && today.getDate() < birthDate.getDate())
  ) {
    age--;
  }
  return age >= 0 ? age : "";
};

const matches = (value, term) =>
  (value || "").toString().toLowerCase().includes(term);

/** Builds a worksheet from an explicit header row so no column can collapse. */
const buildSheet = (headers, rows, widths) => {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws["!cols"] = headers.map((header, i) => ({
    wch: widths?.[i] || Math.max(12, String(header).length + 2),
  }));
  ws["!freeze"] = { xSplit: 0, ySplit: 1 };
  return ws;
};

const applyFamilyFilters = (families, filters) => {
  let data = [...families];

  if (filters.search) {
    const term = filters.search.toLowerCase();
    data = data.filter((family) => {
      const f = readFamily(family);
      return (
        matches(f.headName, term) ||
        matches(f.memberNo, term) ||
        matches(f.familyId, term) ||
        matches(f.mobile, term) ||
        matches(f.email, term) ||
        matches(f.occupation, term) ||
        matches(f.branch, term) ||
        matches(f.homeArea, term) ||
        matches(f.village, term) ||
        f.members.some((m) => matches(m.fullName, term))
      );
    });
  }

  if (filters.area) {
    const term = filters.area.toLowerCase();
    data = data.filter((family) => {
      const f = readFamily(family);
      return matches(f.branch, term) || matches(f.homeArea, term);
    });
  }

  if (filters.locality) {
    const term = filters.locality.toLowerCase();
    data = data.filter((family) => {
      const f = readFamily(family);
      return matches(f.village, term);
    });
  }

  if (filters.city) {
    const term = filters.city.toLowerCase();
    data = data.filter((family) => {
      const f = readFamily(family);
      return matches(f.homeCity, term) || matches(f.district, term);
    });
  }

  if (filters.fromDate) {
    const from = new Date(filters.fromDate);
    from.setHours(0, 0, 0, 0);
    data = data.filter((family) => new Date(family.createdAt) >= from);
  }

  if (filters.toDate) {
    const to = new Date(filters.toDate);
    to.setHours(23, 59, 59, 999);
    data = data.filter((family) => new Date(family.createdAt) <= to);
  }

  return data;
};

/**
 * Builds the families workbook. Kept separate from the download step so the
 * sheet contents can be verified without a browser.
 */
export const buildFamiliesWorkbook = (families = [], filters = {}) => {
  const filteredData = applyFamilyFilters(families, filters);

  // ---- Sheet 1: one row per family -------------------------------------
  const familyHeaders = [
    t("srNo"),
    t("familyId"),
    t("memberNo"),
    t("headOfFamily"),
    t("occupation"),
    t("mobile"),
    t("phone"),
    t("officePhone"),
    t("email"),
    t("homeAddress"),
    t("homeArea"),
    t("homeCity"),
    t("homePincode"),
    t("officeAddress"),
    t("branch"),
    t("village"),
    t("taluka"),
    t("district"),
    t("postalAddress"),
    t("correspondencePincode"),
    t("correspondencePhone"),
    t("nativePlace"),
    t("totalMembers"),
    t("familyMembers"),
    t("formFillerName"),
    t("formFilledDate"),
    t("addedDate"),
  ];

  const familyWidths = [
    6, 14, 12, 28, 18, 14, 14, 14, 26, 34, 16, 16, 12, 30, 16, 16, 16, 16, 32,
    12, 14, 18, 10, 45, 22, 14, 14,
  ];

  const familyRows = filteredData.map((family, index) => {
    const f = readFamily(family);
    const memberSummary = f.members
      .map(
        (member) =>
          `${member.fullName} (${tv(member.relationToHead) || t("values.Other")})`,
      )
      .join("; ");

    return [
      index + 1,
      f.familyId,
      f.memberNo,
      f.headName,
      tv(f.occupation) || "",
      f.mobile,
      f.phone,
      f.officePhone,
      f.email,
      f.homeAddress,
      f.homeArea,
      f.homeCity,
      f.homePincode,
      f.officeAddress,
      f.branch,
      f.village,
      f.taluka,
      f.district,
      f.postalAddress,
      f.corrPincode,
      f.corrPhone,
      f.nativePlace,
      f.members.length,
      memberSummary,
      f.formFillerName,
      formatDate(f.formFillerDate),
      formatDate(family.createdAt),
    ];
  });

  // ---- Sheet 2: one row per family member ------------------------------
  const memberHeaders = [
    t("srNo"),
    t("familyId"),
    t("memberNo"),
    t("headOfFamily"),
    t("name"),
    t("relationToHead"),
    t("nativePlace"),
    t("dateOfBirth"),
    t("age"),
    t("gender"),
    t("maritalStatus"),
    t("education"),
    t("businessActivity"),
    t("memberOwnNo"),
    t("bloodGroup"),
    t("mobile"),
    t("aadharNumber"),
    t("panNumber"),
  ];

  const memberWidths = [
    6, 14, 12, 28, 28, 14, 18, 14, 6, 10, 14, 20, 22, 12, 12, 14, 18, 14,
  ];

  const memberRows = [];
  filteredData.forEach((family) => {
    const f = readFamily(family);
    f.members.forEach((member) => {
      memberRows.push([
        memberRows.length + 1,
        f.familyId,
        f.memberNo,
        f.headName,
        member.fullName || "",
        tv(member.relationToHead) || "",
        member.nativePlace || f.nativePlace || "",
        formatDate(member.dateOfBirth),
        member.age || calculateAge(member.dateOfBirth),
        tv(member.gender) || "",
        tv(member.maritalStatus) || "",
        tv(member.education) || "",
        tv(member.businessActivity || member.occupation) || "",
        member.memberNo || "",
        member.bloodGroup || "",
        member.mobileNumber || "",
        member.aadharNumber || "",
        member.panNumber || "",
      ]);
    });
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(familyHeaders, familyRows, familyWidths),
    t("familyRecords"),
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(memberHeaders, memberRows, memberWidths),
    t("familyMembersSheet"),
  );

  const metadata = [
    [t("exportInfo")],
    [t("exportDate"), new Date().toLocaleString()],
    [t("totalFamilies"), filteredData.length],
    [t("totalMembers"), memberRows.length],
    [t("generatedBy"), "Community Portal System"],
  ];
  const wsMeta = XLSX.utils.aoa_to_sheet(metadata);
  wsMeta["!cols"] = [{ wch: 22 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, wsMeta, t("exportInfoSheet"));

  return {
    wb,
    familyCount: filteredData.length,
    memberCount: memberRows.length,
  };
};

const downloadWorkbook = (wb, fileName) => {
  const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([excelBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  saveAs(blob, `${fileName}_${new Date().toISOString().split("T")[0]}.xlsx`);
};

export const exportFamiliesToExcel = (
  families = [],
  filters = {},
  fileName = "community_families",
) => {
  try {
    const { wb, familyCount, memberCount } = buildFamiliesWorkbook(
      families,
      filters,
    );
    downloadWorkbook(wb, fileName);

    return {
      success: true,
      message: `Exported ${familyCount} families (${memberCount} members) successfully!`,
      count: familyCount,
    };
  } catch (error) {
    console.error("Error exporting to Excel:", error);
    return {
      success: false,
      message: "Failed to export data. Please try again.",
    };
  }
};

export const exportDeceasedToExcel = (
  deceasedRecords = [],
  filters = {},
  fileName = "deceased_records",
) => {
  try {
    let filteredData = [...deceasedRecords];

    if (filters.search) {
      const term = filters.search.toLowerCase();
      filteredData = filteredData.filter(
        (record) =>
          matches(record.fullName, term) ||
          matches(record.city, term) ||
          matches(record.area, term) ||
          matches(record.village, term),
      );
    }

    if (filters.area) {
      const term = filters.area.toLowerCase();
      filteredData = filteredData.filter(
        (record) =>
          matches(record.area, term) ||
          matches(record.village, term) ||
          matches(record.city, term),
      );
    }

    if (filters.city) {
      const term = filters.city.toLowerCase();
      filteredData = filteredData.filter((record) =>
        matches(record.city, term),
      );
    }

    if (filters.fromDate) {
      const from = new Date(filters.fromDate);
      from.setHours(0, 0, 0, 0);
      filteredData = filteredData.filter(
        (record) => new Date(record.dateOfDeath) >= from,
      );
    }

    if (filters.toDate) {
      const to = new Date(filters.toDate);
      to.setHours(23, 59, 59, 999);
      filteredData = filteredData.filter(
        (record) => new Date(record.dateOfDeath) <= to,
      );
    }

    const headers = [
      t("srNo"),
      t("name"),
      t("dateOfDeath"),
      t("gujaratiDate"),
      t("dateOfBirth"),
      t("ageAtDeath"),
      t("gender"),
      t("relationToHead"),
      t("village"),
      t("city"),
      t("area"),
      t("causeOfDeath"),
      t("lastRitesPlace"),
      t("familyId"),
      t("remarks"),
      t("addedDate"),
    ];

    const widths = [
      6, 26, 14, 24, 14, 10, 10, 18, 18, 16, 20, 24, 24, 14, 30, 14,
    ];

    const rows = filteredData.map((record, index) => [
      index + 1,
      record.fullName || "",
      formatDate(record.dateOfDeath),
      record.dateOfDeathGujarati || "",
      formatDate(record.dateOfBirth),
      record.ageAtDeath ?? "",
      tv(record.gender) || "",
      tv(record.relationToHead) || "",
      record.village || "",
      record.city || "",
      record.area || "",
      record.causeOfDeath || "",
      record.lastRitesPlace || "",
      record.familyId || "",
      record.remarks || "",
      formatDate(record.createdAt),
    ]);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      buildSheet(headers, rows, widths),
      t("deceasedRecords"),
    );

    const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = new Blob([excelBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    saveAs(blob, `${fileName}_${new Date().toISOString().split("T")[0]}.xlsx`);

    return {
      success: true,
      message: `Exported ${filteredData.length} deceased records successfully!`,
      count: filteredData.length,
    };
  } catch (error) {
    console.error("Error exporting deceased records:", error);
    return { success: false, message: "Failed to export deceased records." };
  }
};
