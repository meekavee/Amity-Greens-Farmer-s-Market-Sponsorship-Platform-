function doPost(event) {
  let uploadedFile = null;
  try {
    const properties = PropertiesService.getScriptProperties();
    const request = JSON.parse(event.postData.contents);
    const expectedSecret = properties.getProperty("SHARED_SECRET");

    if (!expectedSecret || request.secret !== expectedSecret) {
      return jsonResponse({ status: "error", error: "Unauthorized request." });
    }

    const formId = properties.getProperty("FORM_ID");
    if (!formId) {
      return jsonResponse({ status: "error", error: "FORM_ID is not configured." });
    }

    const form = FormApp.openById(formId);
    const answers = request.response;
    const fields = [
      ["Company/Sponsor Name", answers.companyName],
      ["Representative's First Name", answers.representativeFirstName],
      ["Last Name", answers.representativeLastName],
      ["Email Address", answers.contactEmail],
      ["Phone Number", answers.phone],
      ["Sponsorship Category", answers.category],
      ["Details", answers.details],
      ["Proposed Sponsorship Amount (PHP)", answers.proposedAmount],
      ["Budget Outline", ""]
    ];
    const itemsByTitle = new Map(form.getItems().map((item) => [item.getTitle(), item]));
    const missingTitle = fields
      .map(([title]) => title)
      .find((title) => !itemsByTitle.has(title));
    if (missingTitle) {
      throw new Error(`Google Form is missing the "${missingTitle}" question.`);
    }

    if (request.budgetFile) {
      const folderId = properties.getProperty("UPLOAD_FOLDER_ID");
      if (!folderId) {
        throw new Error("UPLOAD_FOLDER_ID is not configured.");
      }
      const fileBlob = Utilities.newBlob(
        Utilities.base64Decode(request.budgetFile.data),
        request.budgetFile.mimeType,
        request.budgetFile.name
      );
      uploadedFile = DriveApp.getFolderById(folderId).createFile(fileBlob);
      answers.budgetReference = uploadedFile.getUrl();
    }

    fields[fields.length - 1][1] = answers.budgetReference;
    const formResponse = form.createResponse();

    fields.forEach(([title, value]) => {
      const item = itemsByTitle.get(title);
      const answer = String(value || "");
      let itemResponse;
      switch (item.getType()) {
        case FormApp.ItemType.TEXT:
          itemResponse = item.asTextItem().createResponse(answer);
          break;
        case FormApp.ItemType.PARAGRAPH_TEXT:
          itemResponse = item.asParagraphTextItem().createResponse(answer);
          break;
        case FormApp.ItemType.MULTIPLE_CHOICE:
          itemResponse = item.asMultipleChoiceItem().createResponse(answer);
          break;
        case FormApp.ItemType.LIST:
          itemResponse = item.asListItem().createResponse(answer);
          break;
        default:
          throw new Error(`The "${title}" question must be a short answer, paragraph, multiple choice, or dropdown.`);
      }
      formResponse.withItemResponse(itemResponse);
    });

    const submittedResponse = formResponse.submit();
    return jsonResponse({ status: "ok", responseId: submittedResponse.getId() });
  } catch (error) {
    if (uploadedFile) {
      uploadedFile.setTrashed(true);
    }
    return jsonResponse({ status: "error", error: error.message });
  }
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
