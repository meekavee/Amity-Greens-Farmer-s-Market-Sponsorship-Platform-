(() => {
  const api = window.amityGreensApi;

  if (api && window.location.pathname.includes("/organizer-pov/")) {
    api.requireSession("../landing-page/landing-page.html", "organizer");
  }

  const dashboardBudgetTotal = document.getElementById("overall-budget-total");
  const sponsorBudgetList = document.getElementById("sponsor-budget-list");

  if (dashboardBudgetTotal && sponsorBudgetList && api?.getToken()) {
    const loadDashboardBudgets = async () => {
      const pageSize = 100;
      const firstPage = await api.request(`/applications?page=1&pageSize=${pageSize}`);
      const applications = [...firstPage.applications];

      for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
        const result = await api.request(`/applications?page=${page}&pageSize=${pageSize}`);
        applications.push(...result.applications);
      }

      const now = new Date();
      const currentMonth = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      const monthApplications = applications.filter((application) => {
        const submittedAt = new Date(application.submitted_at);
        return submittedAt.getFullYear() === now.getFullYear()
          && submittedAt.getMonth() === now.getMonth();
      });
      const currency = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
      const total = monthApplications.reduce(
        (sum, application) => sum + (application.proposed_amount == null ? 0 : Number(application.proposed_amount)),
        0
      );
      const sponsorBudgets = new Map();

      monthApplications.forEach((application) => {
        const sponsor = application.company_name || application.representative_name || application.sponsor_email;
        if (!sponsorBudgets.has(sponsor)) {
          sponsorBudgets.set(sponsor, { amount: 0, hasAmount: false, plans: [] });
        }

        const sponsorBudget = sponsorBudgets.get(sponsor);
        if (application.proposed_amount != null) {
          sponsorBudget.amount += Number(application.proposed_amount);
          sponsorBudget.hasAmount = true;
        }
        if (application.budget_reference) {
          sponsorBudget.plans.push(application.budget_reference);
        }
      });

      const title = document.getElementById("overall-budget-title");
      if (title) title.textContent = `Proposed Budget for ${currentMonth}`;
      dashboardBudgetTotal.textContent = `${currency.format(total)} across ${monthApplications.length} application${monthApplications.length === 1 ? "" : "s"} this month`;
      sponsorBudgetList.replaceChildren();

      if (sponsorBudgets.size === 0) {
        const emptyMessage = document.createElement("li");
        emptyMessage.textContent = "No applications submitted this month.";
        sponsorBudgetList.append(emptyMessage);
        return;
      }

      sponsorBudgets.forEach((budget, sponsor) => {
        const item = document.createElement("li");
        const amount = budget.hasAmount ? currency.format(budget.amount) : "Amount not provided";
        const plans = budget.plans.length > 0 ? budget.plans.join(", ") : "No budget plan attached";
        item.textContent = `${sponsor}: ${amount} — Budget plan: ${plans}`;
        sponsorBudgetList.append(item);
      });
    };

    loadDashboardBudgets().catch((error) => {
      dashboardBudgetTotal.textContent = `Could not load budget data: ${error.message}`;
      sponsorBudgetList.replaceChildren();
    });
  }

  document.addEventListener("click", (event) => {
    const redirectTarget = event.target.closest("[data-redirect], .review");

    if (!redirectTarget) {
      return;
    }

    const destination = redirectTarget.dataset.redirect ||
      (redirectTarget.classList.contains("review") ? "Review-application.html" : "");

    if (!destination) {
      return;
    }

    event.preventDefault();
    if (redirectTarget.dataset.applicationId) {
      sessionStorage.setItem("amityGreensReviewApplicationId", redirectTarget.dataset.applicationId);
    }
    window.location.href = new URL(destination, window.location.href).href;
  });

  const applicationTable = document.querySelector(".table");

  if (applicationTable && api?.getToken()) {
    const searchInput = document.getElementById("application-search");
    const statusFilter = document.getElementById("application-status");
    const categoryFilter = document.getElementById("application-category");
    const dateFilter = document.getElementById("application-date");
    const pageStatus = document.getElementById("application-page-status");
    const previousButton = document.getElementById("application-previous");
    const nextButton = document.getElementById("application-next");
    let currentPage = 1;
    let totalPages = 1;
    let searchTimeout;

    const loadApplications = async () => {
      const parameters = new URLSearchParams({ page: String(currentPage), pageSize: "10" });
      const search = searchInput?.value.trim();

      if (search) parameters.set("search", search);
      if (statusFilter?.value) parameters.set("status", statusFilter.value);
      if (categoryFilter?.value) parameters.set("category", categoryFilter.value);
      if (dateFilter?.value) parameters.set("submittedOn", dateFilter.value);

      const { applications, pagination } = await api.request(`/applications?${parameters}`);
      currentPage = pagination.page;
      totalPages = pagination.totalPages;

      applicationTable.querySelectorAll("tr:not(:first-child)").forEach((row) => row.remove());

      if (applications.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.textContent = "No applications found.";
        row.append(cell);
        applicationTable.append(row);
      } else {
        applications.forEach((application) => {
          const row = document.createElement("tr");
          const sponsorCell = document.createElement("td");
          const categoryCell = document.createElement("td");
          const dateCell = document.createElement("td");
          const statusCell = document.createElement("td");
          const actionCell = document.createElement("td");
          const reviewButton = document.createElement("button");

          sponsorCell.textContent = application.company_name || application.representative_name || application.sponsor_email;
          categoryCell.textContent = application.category;
          dateCell.className = "date";
          dateCell.textContent = new Date(application.submitted_at).toLocaleDateString();
          statusCell.className = "application-decision";
          statusCell.dataset.status = application.status;
          if (application.status === "approved") {
            statusCell.textContent = "Accepted";
            statusCell.setAttribute("aria-label", "Accepted");
          } else if (application.status === "rejected") {
            statusCell.textContent = "Rejected";
            statusCell.setAttribute("aria-label", "Rejected");
          } else {
            statusCell.textContent = "Pending";
            statusCell.setAttribute("aria-label", "Pending");
          }
          reviewButton.className = "review";
          reviewButton.type = "button";
          reviewButton.dataset.applicationId = application.id;
          reviewButton.dataset.redirect = "Review-application.html";
          reviewButton.textContent = "Review";
          actionCell.append(reviewButton);
          row.append(sponsorCell, categoryCell, dateCell, statusCell, actionCell);
          applicationTable.append(row);
        });
      }

      const count = document.querySelector(".app-count");
      if (count) count.textContent = pagination.totalItems;
      if (pageStatus) pageStatus.textContent = `Page ${currentPage} of ${totalPages}`;
      if (previousButton) previousButton.disabled = currentPage <= 1;
      if (nextButton) nextButton.disabled = currentPage >= totalPages;
    };

    const resetAndLoad = () => {
      currentPage = 1;
      loadApplications().catch((error) => alert(error.message));
    };

    searchInput?.addEventListener("input", () => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(resetAndLoad, 250);
    });
    [statusFilter, categoryFilter, dateFilter].filter(Boolean).forEach((filter) => {
      filter.addEventListener("change", resetAndLoad);
    });
    previousButton?.addEventListener("click", () => {
      if (currentPage > 1) {
        currentPage -= 1;
        loadApplications().catch((error) => alert(error.message));
      }
    });
    nextButton?.addEventListener("click", () => {
      if (currentPage < totalPages) {
        currentPage += 1;
        loadApplications().catch((error) => alert(error.message));
      }
    });

    loadApplications().catch((error) => alert(error.message));
  }

  const reviewPanel = document.querySelector(".sponsor-form");

  if (reviewPanel && api?.getToken()) {
    const applicationId = sessionStorage.getItem("amityGreensReviewApplicationId");
    const setField = (field, value) => {
      const element = reviewPanel.querySelector(`[data-application-field="${field}"]`);
      if (element) element.textContent = value || "Not provided";
    };
    const decisionPanel = document.querySelector(".decision");
    const acceptedState = document.getElementById("accepted-state");
    const rejectedState = document.getElementById("rejected-state");
    const formReportButton = document.querySelector('.review-export-actions button[title="Form Report"]');
    const exportFileButton = document.querySelector('.review-export-actions button[title="Export file"]');
    const clearReviewLoading = () => {
      reviewPanel.classList.remove("is-loading");
      reviewPanel.setAttribute("aria-busy", "false");
    };

    formReportButton?.addEventListener("click", () => {
      const reportWindow = window.open("", "_blank");

      if (!reportWindow) {
        alert("Allow pop-ups to open the form report.");
        return;
      }

      const companyName = reviewPanel.querySelector('[data-application-field="company"]')?.textContent.trim() || "Sponsor";
      const representativeName = reviewPanel.querySelector('[data-application-field="representative"]')?.textContent.trim() || "Representative Name";
      const emailAddress = reviewPanel.querySelector('[data-application-field="email"]')?.textContent.trim() || "Email";
      const phoneNumber = reviewPanel.querySelector('[data-application-field="phone"]')?.textContent.trim() || "Phone Number";
      const category = reviewPanel.querySelector('[data-application-field="category"]')?.textContent.trim() || "Category";
      const amount = reviewPanel.querySelector('[data-application-field="amount"]')?.textContent.trim() || "Budget";
      const details = reviewPanel.querySelector('[data-application-field="details"]')?.textContent.trim() || "Details";
      const submitted = reviewPanel.querySelector('[data-application-field="submitted"]')?.textContent.trim() || "10/05/26";

      const template = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <title>AMITY GREENS</title>
          <style>
            html, body {
              margin: 0;
              padding: 0;
              background: #e8e8e8;
              color: #0a3d4d;
              font-family: Arial, Helvetica, sans-serif;
            }
            body {
              display: flex;
              justify-content: center;
              align-items: flex-start;
              padding: 0;
            }
            .page {
              width: 330px;
              min-height: 500px;
              background: #f3efe8;
              border-left: 26px solid #0a3d4d;
              box-sizing: border-box;
              padding: 0;
              margin: 0;
            }
            .content {
              padding: 28px 22px 20px 25px;
            }
            .brand {
              margin: 0;
              font-size: 28px;
              line-height: 1.15;
              font-weight: 700;
              color: #0a3d4d;
              letter-spacing: 0.02em;
            }
            .meta {
              margin: 0;
              font-size: 12px;
              color: #0a3d4d;
              line-height: 1.3;
            }
            .divider {
              border: 0;
              border-top: 2px solid #d9a25f;
              margin: 16px 0 12px 0;
            }
            .field {
              margin: 0 0 12px 0;
            }
            .field-label {
              display: block;
              font-size: 13px;
              font-weight: 700;
              color: #0a3d4d;
              margin-bottom: 2px;
            }
            .field-label.small {
              font-size: 7px;
            }
            .field-value {
              display: block;
              font-size: 12px;
              line-height: 1.35;
              color: #0a3d4d;
            }
            @media print {
              body {
                background: white;
              }
              .page {
                width: 100%;
                min-height: auto;
                border-left: 26px solid #0a3d4d;
              }
            }
          </style>
        </head>
        <body>
          <div class="page">
            <div class="content">
              <h1 class="brand">AMITY GREENS</h1>
              <p class="meta">amitygreens.org@gmail.com</p>
              <p class="meta">09XX-XXX-XXXX</p>

              <hr class="divider" />

              <div class="field">
                <span class="field-value">${submitted}</span>
              </div>

              <div class="field">
                <span class="field-value">${companyName}</span>
              </div>

              <div class="field">
                <span class="field-value">${representativeName}</span>
              </div>

              <div class="field">
                <span class="field-value">${emailAddress}</span>
              </div>

              <div class="field">
                <span class="field-value">${phoneNumber}</span>
              </div>

              <div class="field" style="margin-top: 20px;">
                <span class="field-label small">Sponsorship Category</span>
                <span class="field-value">${category}</span>
              </div>

              <div class="field" style="margin-top: 20px;">
                <span class="field-label small">Proposed Budget</span>
                <span class="field-value">${amount}</span>
              </div>

              <div class="field" style="margin-top: 20px;">
                <span class="field-value">${details}</span>
              </div>
            </div>
          </div>
        </body>
        </html>
      `;

      reportWindow.document.write(template);
      reportWindow.document.close();
      reportWindow.requestAnimationFrame(() => {
        reportWindow.focus();
        reportWindow.print();
      });
    });

    exportFileButton?.addEventListener("click", () => {
      const companyName = reviewPanel.querySelector('[data-application-field="company"]')?.textContent.trim() || "Sponsor";
      const representativeName = reviewPanel.querySelector('[data-application-field="representative"]')?.textContent.trim() || "Representative Name";
      const emailAddress = reviewPanel.querySelector('[data-application-field="email"]')?.textContent.trim() || "amitygreens.org@gmail.com";
      const phoneNumber = reviewPanel.querySelector('[data-application-field="phone"]')?.textContent.trim() || "09XX-XXX-XXXX";
      const category = reviewPanel.querySelector('[data-application-field="category"]')?.textContent.trim() || "Category";
      const amount = reviewPanel.querySelector('[data-application-field="amount"]')?.textContent.trim() || "Budget";
      const details = reviewPanel.querySelector('[data-application-field="details"]')?.textContent.trim() || "Details";
      const submitted = reviewPanel.querySelector('[data-application-field="submitted"]')?.textContent.trim() || "10/05/26";

      const template = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <title>AMITY GREENS</title>
          <style>
            html, body {
              margin: 0;
              padding: 0;
              background: #e8e8e8;
              color: #0a3d4d;
              font-family: Arial, Helvetica, sans-serif;
            }
            body {
              display: flex;
              justify-content: center;
              align-items: flex-start;
              padding: 0;
            }
            .page {
              width: 330px;
              min-height: 500px;
              background: #f3efe8;
              border-left: 26px solid #0a3d4d;
              box-sizing: border-box;
              padding: 0;
              margin: 0;
            }
            .content {
              padding: 28px 22px 20px 25px;
            }
            .brand {
              margin: 0;
              font-size: 18px;
              line-height: 1.15;
              font-weight: 700;
              color: #0a3d4d;
              letter-spacing: 0.02em;
            }
            .meta {
              margin: 0;
              font-size: 10px;
              color: #0a3d4d;
              line-height: 1.3;
            }
            .divider {
              border: 0;
              border-top: 2px solid #d9a25f;
              margin: 16px 0 12px 0;
            }
            .field {
              margin: 0;
            }
            .field-label {
              display: block;
              font-size: 13px;
              font-weight: 700;
              color: #0a3d4d;
              margin-bottom: 2px;
            }
            .field-label.small {
              font-size: 7px;
            }
            .field-value {
              display: block;
              font-size: 10px;
              line-height: 1.2;
              color: #0a3d4d;
            }
            @media print {
              body { background: white; }
              .page {
                width: 100%;
                min-height: auto;
                border-left: 26px solid #0a3d4d;
              }
            }
          </style>
        </head>
        <body>
          <div class="page">
            <div class="content">
              <h1 class="brand">AMITY GREENS</h1>
              <p class="meta">amitygreens.org@gmail.com</p>
              <p class="meta">09XX-XXX-XXXX</p>

              <hr class="divider" />

              <div class="field">
                <span class="field-value">${submitted}</span>
              </div>

              <div class="field">
                <span class="field-value">${companyName}</span>
              </div>

              <div class="field">
                <span class="field-value">${representativeName}</span>
              </div>

              <div class="field">
                <span class="field-value">${emailAddress}</span>
              </div>

              <div class="field">
                <span class="field-value">${phoneNumber}</span>
              </div>

              <div class="field" style="margin-top: 20px;">
                <span class="field-label small">Sponsorship Category</span>
                <span class="field-value">${category}</span>
              </div>

              <div class="field" style="margin-top: 10px;">
                <span class="field-label small">Proposed Budget</span>
                <span class="field-value">${amount}</span>
              </div>

              <div class="field" style="margin-top: 20px;">
                <span class="field-value">${details}</span>
              </div>
            </div>
          </div>
        </body>
        </html>
      `;

      const exportFilename = `${(companyName || "sponsor").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sponsor"}-report.html`;
      const downloadUrl = URL.createObjectURL(new Blob([template], { type: "text/html;charset=utf-8" }));
      const downloadLink = document.createElement("a");
      downloadLink.href = downloadUrl;
      downloadLink.download = exportFilename;
      document.body.append(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    });

    if (!applicationId) {
      clearReviewLoading();
      reviewPanel.textContent = "Select an application from the applications list to review its submission.";
    } else {
      api.request(`/applications/${encodeURIComponent(applicationId)}`).then(({ application }) => {
        setField("company", application.company_name);
        setField("representative", application.representative_name);
        setField("email", application.sponsor_email);
        setField("phone", application.sponsor_phone);
        setField("category", application.category);
        setField("amount", application.proposed_amount == null ? "Not specified" : new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(application.proposed_amount)));
        setField("status", application.status === "approved" || application.status === "rejected"
          ? application.status
          : "pending");
        setField("submitted", new Date(application.submitted_at).toLocaleDateString());
        setField("details", application.details);
        setField("budget", application.budget_reference);
        clearReviewLoading();

        if (application.status === "approved" || application.status === "rejected") {
          if (decisionPanel) decisionPanel.hidden = true;
          if (acceptedState) acceptedState.hidden = application.status !== "approved";
          if (rejectedState) rejectedState.hidden = application.status !== "rejected";
        }
      }).catch((error) => {
        clearReviewLoading();
        reviewPanel.textContent = error.message;
      });
    }
  }

  const calendarGrid = document.getElementById("calendar-grid");

  if (calendarGrid && api?.getToken()) {
    const monthLabel = document.getElementById("calendar-month-label");
    const previousMonthButton = document.getElementById("calendar-previous-month");
    const nextMonthButton = document.getElementById("calendar-next-month");
    const todayButton = document.getElementById("calendar-today");
    const searchInput = document.getElementById("calendar-event-search");
    const selectedDateLabel = document.getElementById("calendar-selected-date");
    const selectedCount = document.getElementById("calendar-selected-count");
    const selectedEvents = document.getElementById("calendar-selected-events");
    const nextEventPanel = document.querySelector(".next-event");
    const upcomingMeetingPanel = document.querySelector(".upcoming-meeting");
    const allEvents = [];
    const today = new Date();
    let displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    let selectedDateKey = toCalendarDateKey(today);

    function toCalendarDateKey(date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }

    const formatCalendarDate = (date) => date.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric"
    });

    const getEventsForDate = (dateKey) => {
      const search = searchInput?.value.trim().toLowerCase() || "";

      return allEvents.filter((event) => {
        const startsAt = new Date(event.starts_at);
        const matchesDate = !Number.isNaN(startsAt.getTime()) && toCalendarDateKey(startsAt) === dateKey;
        const matchesSearch = !search || `${event.summary} ${event.location || ""}`.toLowerCase().includes(search);
        return matchesDate && matchesSearch;
      }).sort((first, second) => new Date(first.starts_at) - new Date(second.starts_at));
    };

    const createEventItem = (event, tooltip = false) => {
      const item = document.createElement(tooltip ? "li" : "article");
      if (!tooltip) item.className = "calendar-selected-event";

      const startsAt = new Date(event.starts_at);
      const time = document.createElement("time");
      time.dateTime = startsAt.toISOString();
      time.textContent = startsAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

      const summary = document.createElement("strong");
      summary.textContent = event.summary;
      item.append(time, summary);

      if (event.location) {
        const location = document.createElement("span");
        location.className = tooltip ? "calendar-tooltip-location" : "";
        location.textContent = event.location;
        item.append(location);
      }

      if (event.ends_at) {
        const endTime = new Date(event.ends_at);
        const endLabel = document.createElement("span");
        endLabel.textContent = `Until ${endTime.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
        item.append(endLabel);
      }

      return item;
    };

    const renderSelectedDate = () => {
      const [year, month, day] = selectedDateKey.split("-").map(Number);
      const date = new Date(year, month - 1, day);
      const events = getEventsForDate(selectedDateKey);
      selectedDateLabel.textContent = formatCalendarDate(date);
      selectedCount.textContent = events.length
        ? `${events.length} scheduled interview${events.length === 1 ? "" : "s/events"}`
        : "No schedule issued";
      selectedEvents.replaceChildren();

      if (events.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.className = "calendar-no-events";
        emptyMessage.textContent = "No interviews or events scheduled for this date.";
        selectedEvents.append(emptyMessage);
        return;
      }

      events.forEach((event) => selectedEvents.append(createEventItem(event)));
    };

    const renderCalendar = () => {
      const year = displayedMonth.getFullYear();
      const month = displayedMonth.getMonth();
      const firstWeekday = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
      monthLabel.textContent = displayedMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      calendarGrid.replaceChildren();

      for (let cellIndex = 0; cellIndex < totalCells; cellIndex += 1) {
        const dayNumber = cellIndex - firstWeekday + 1;

        if (dayNumber < 1 || dayNumber > daysInMonth) {
          const emptyCell = document.createElement("div");
          emptyCell.className = "calendar-day-empty";
          emptyCell.setAttribute("aria-hidden", "true");
          calendarGrid.append(emptyCell);
          continue;
        }

        const date = new Date(year, month, dayNumber);
        const dateKey = toCalendarDateKey(date);
        const events = getEventsForDate(dateKey);
        const dayCell = document.createElement("div");
        dayCell.className = "calendar-day";
        dayCell.dataset.column = String(cellIndex % 7);

        const dayButton = document.createElement("button");
        dayButton.type = "button";
        dayButton.className = "calendar-day-button";
        dayButton.setAttribute("aria-pressed", String(dateKey === selectedDateKey));
        dayButton.setAttribute("aria-label", `${formatCalendarDate(date)}${events.length ? `, ${events.length} scheduled interviews or events, schedule issued` : ", no schedule issued"}`);
        if (dateKey === toCalendarDateKey(today)) dayButton.setAttribute("aria-current", "date");

        const dayNumberLabel = document.createElement("span");
        dayNumberLabel.className = "calendar-day-number";
        dayNumberLabel.textContent = String(dayNumber);
        dayButton.append(dayNumberLabel);

        const markers = document.createElement("span");
        markers.className = "calendar-day-markers";
        if (events.length > 0) {
          const issuedMark = document.createElement("span");
          issuedMark.setAttribute("aria-hidden", "true");
          issuedMark.textContent = "\u2713";
          const eventCount = document.createElement("span");
          eventCount.className = "calendar-event-count";
          eventCount.textContent = String(events.length);
          markers.append(issuedMark, eventCount);
        }
        dayButton.append(markers);
        dayButton.addEventListener("click", () => {
          selectedDateKey = dateKey;
          renderCalendar();
          renderSelectedDate();
        });

        const tooltip = document.createElement("div");
        tooltip.className = "calendar-tooltip";
        tooltip.setAttribute("role", "tooltip");
        const tooltipTitle = document.createElement("strong");
        tooltipTitle.className = "calendar-tooltip-date";
        tooltipTitle.textContent = formatCalendarDate(date);
        tooltip.append(tooltipTitle);

        if (events.length === 0) {
          const emptyMessage = document.createElement("span");
          emptyMessage.textContent = "No interviews or events scheduled.";
          tooltip.append(emptyMessage);
        } else {
          const tooltipList = document.createElement("ul");
          tooltipList.className = "calendar-tooltip-list";
          events.forEach((event) => tooltipList.append(createEventItem(event, true)));
          tooltip.append(tooltipList);
        }

        dayCell.append(dayButton, tooltip);
        calendarGrid.append(dayCell);
      }
    };

    const renderUpcomingCard = (container, event, emptyText) => {
      container.replaceChildren();
      if (!event) {
        container.textContent = emptyText;
        return;
      }

      const summary = document.createElement("strong");
      summary.textContent = event.summary;
      const date = document.createElement("span");
      date.className = "calendar-summary-date";
      date.textContent = new Date(event.starts_at).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
      container.append(summary, date);
    };

    previousMonthButton.addEventListener("click", () => {
      displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
      renderCalendar();
    });
    nextMonthButton.addEventListener("click", () => {
      displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
      renderCalendar();
    });
    todayButton.addEventListener("click", () => {
      displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      selectedDateKey = toCalendarDateKey(today);
      renderCalendar();
      renderSelectedDate();
    });
    searchInput.addEventListener("input", () => {
      renderCalendar();
      renderSelectedDate();
    });

    renderCalendar();
    renderSelectedDate();
    api.request("/calendar/events").then(({ events }) => {
      allEvents.push(...events);
      const futureEvents = events
        .filter((event) => new Date(event.starts_at) >= new Date())
        .sort((first, second) => new Date(first.starts_at) - new Date(second.starts_at));
      const upcomingInterviews = futureEvents.filter((event) => /interview|meeting/i.test(event.summary));

      renderUpcomingCard(nextEventPanel, futureEvents[0], "No upcoming events");
      renderUpcomingCard(upcomingMeetingPanel, upcomingInterviews[0], "No upcoming interviews");
      renderCalendar();
      renderSelectedDate();
    }).catch((error) => {
      selectedEvents.textContent = error.message;
    });
  }

  const connectCalendarButton = document.getElementById("connect-google-calendar");
  const saveAvailabilityButton = document.getElementById("save-availability");
  const calendarStatus = document.getElementById("calendar-connection-status");
  const availabilityDate = document.getElementById("availability-date");

  if (connectCalendarButton && saveAvailabilityButton && calendarStatus && api?.getToken()) {
    const today = new Date();
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    availabilityDate.min = today.toISOString().slice(0, 10);

    const loadCalendarStatus = async () => {
      const { configured, connected } = await api.request("/calendar/status");

      if (!configured) {
        calendarStatus.textContent = "Google Calendar is not configured. Add the Google OAuth settings to backend/.env.";
        connectCalendarButton.disabled = true;
        saveAvailabilityButton.disabled = true;
        return;
      }

      connectCalendarButton.disabled = false;
      connectCalendarButton.textContent = connected ? "Reconnect Google Calendar" : "Connect Google Calendar";
      saveAvailabilityButton.disabled = !connected;
      calendarStatus.textContent = connected
        ? "Google Calendar is connected. Choose a date and time slots to publish availability."
        : "Connect your organizer Google Calendar before saving availability.";
    };

    connectCalendarButton.addEventListener("click", async () => {
      connectCalendarButton.disabled = true;
      calendarStatus.textContent = "Opening Google authorization...";

      try {
        const { authorizationUrl } = await api.request("/calendar/connect");
        window.location.assign(authorizationUrl);
      } catch (error) {
        calendarStatus.textContent = error.message;
        connectCalendarButton.disabled = false;
      }
    });

    saveAvailabilityButton.addEventListener("click", async () => {
      const selectedDate = availabilityDate.value;
      const selectedTimes = [...document.querySelectorAll(".timeslot input:checked")];

      if (!selectedDate) {
        calendarStatus.textContent = "Choose a meeting date first.";
        availabilityDate.focus();
        return;
      }

      if (selectedTimes.length === 0) {
        calendarStatus.textContent = "Select at least one available time.";
        return;
      }

      const [year, month, day] = selectedDate.split("-").map(Number);
      const location = document.querySelector(".location input")?.value.trim() || "";
      const now = new Date();
      const slots = selectedTimes.map((checkbox) => {
        const [hour, minute] = checkbox.value.split(":").map(Number);
        const startsAt = new Date(year, month - 1, day, hour, minute);
        return { startsAt, endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000) };
      });

      if (slots.some((slot) => slot.startsAt <= now)) {
        calendarStatus.textContent = "Selected meeting times must be in the future.";
        return;
      }

      saveAvailabilityButton.disabled = true;
      let created = 0;

      for (const slot of slots) {
        try {
          await api.request("/calendar/events", {
            method: "POST",
            body: JSON.stringify({
              summary: "Amity Greens Sponsor Meeting Availability",
              description: "Available one-hour meeting slot for a sponsorship discussion.",
              location,
              startsAt: slot.startsAt.toISOString(),
              endsAt: slot.endsAt.toISOString()
            })
          });
          created += 1;
        } catch (error) {
          calendarStatus.textContent = created
            ? `${created} slot(s) were added; the next slot failed: ${error.message}`
            : error.message;
          break;
        }
      }

      if (created === slots.length) {
        calendarStatus.textContent = `${created} availability slot(s) added to Google Calendar.`;
        document.querySelectorAll(".timeslot input:checked").forEach((checkbox) => {
          checkbox.checked = false;
        });
      }

      saveAvailabilityButton.disabled = false;
    });

    loadCalendarStatus().catch((error) => {
      calendarStatus.textContent = error.message;
      connectCalendarButton.disabled = true;
      saveAvailabilityButton.disabled = true;
    });
  }

  document.addEventListener("click", (event) => {
    const decisionButton = event.target.closest("#accept, #reject");
    const applicationId = sessionStorage.getItem("amityGreensReviewApplicationId");

    if (!decisionButton || !applicationId || !api) {
      return;
    }

    event.preventDefault();
    const status = decisionButton.id === "accept" ? "approved" : "rejected";

    api.request(`/applications/${applicationId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    }).then(() => {
      sessionStorage.removeItem("amityGreensReviewApplicationId");
      window.location.href = "Application.html";
    }).catch((error) => alert(error.message));
  });
})();
