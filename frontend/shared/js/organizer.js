(() => {
  const api = window.amityGreensApi;
  const isOrganizerPage = window.location.pathname.includes("/organizer-pov/");
  const meetingClosingTimeZone = "Asia/Manila";
  const meetingClosingTimeSeconds = 18 * 60 * 60;
  const meetingClockFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: meetingClosingTimeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });
  const meetingDateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: meetingClosingTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const getClockTimeInSeconds = (date) => {
    const parts = meetingClockFormatter.formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
    return values.hour * 3600 + values.minute * 60 + values.second;
  };
  const isWithinMeetingHours = (startsAt, endsAt) =>
    getClockTimeInSeconds(startsAt) < meetingClosingTimeSeconds
    && getClockTimeInSeconds(endsAt) <= meetingClosingTimeSeconds;
  const getManilaDateKey = (date) => {
    const values = Object.fromEntries(
      meetingDateFormatter.formatToParts(date).map(({ type, value }) => [type, value])
    );
    return `${values.year}-${values.month}-${values.day}`;
  };
  const isMeetingBusinessDay = (dateKey) => {
    const [year, month, day] = dateKey.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return weekday >= 1 && weekday <= 4;
  };
  const createManilaDateTime = (dateKey, timeKey) => new Date(`${dateKey}T${timeKey}:00+08:00`);
  const getDateKeysInRange = (startKey, endKey) => {
    const [year, month, day] = startKey.split("-").map(Number);
    const [endYear, endMonth, endDay] = endKey.split("-").map(Number);
    const cursor = new Date(Date.UTC(year, month - 1, day));
    const finalDate = new Date(Date.UTC(endYear, endMonth - 1, endDay));
    const keys = [];
    while (cursor <= finalDate) {
      keys.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return keys;
  };
  const getMeetingOccupiedDates = (startsAt, endsAt) => {
    const [startYear, startMonth, startDay] = getManilaDateKey(startsAt).split("-").map(Number);
    const lastOccupied = new Date(endsAt.getTime() - 1);
    const [endYear, endMonth, endDay] = getManilaDateKey(lastOccupied).split("-").map(Number);
    const cursor = new Date(Date.UTC(startYear, startMonth - 1, startDay));
    const finalDate = new Date(Date.UTC(endYear, endMonth - 1, endDay));
    const dates = [];
    while (cursor <= finalDate) {
      dates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return dates;
  };
  const isValidMeetingPeriod = (startsAt, endsAt) =>
    Number.isFinite(startsAt.getTime())
    && Number.isFinite(endsAt.getTime())
    && endsAt > startsAt
    && isWithinMeetingHours(startsAt, endsAt)
    && getMeetingOccupiedDates(startsAt, endsAt).every(isMeetingBusinessDay);

  const organizerSessionReady = isOrganizerPage && api
    ? api.requireSession("../landing-page/landing-page.html", "organizer")
    : Promise.resolve(true);
  let organizerProfileImageUrl = null;
  const applyOrganizerProfileImage = (imageUrl) => {
    if (!imageUrl) return;
    if (organizerProfileImageUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(organizerProfileImageUrl);
    }
    organizerProfileImageUrl = imageUrl;
    document.querySelectorAll(".drawer .avatar img").forEach((image) => {
      image.src = imageUrl;
    });
    const preview = document.getElementById("organizer-profile-image");
    if (preview) preview.src = imageUrl;
  };

  if (isOrganizerPage && api) {
    organizerSessionReady.then(async (authorized) => {
      if (!authorized) return;

      const imageUrl = await api.getProfileImage();
      applyOrganizerProfileImage(imageUrl);

      const emailField = document.getElementById("organizer-profile-email");
      if (emailField) {
        const { user } = await api.request("/me");
        emailField.textContent = user.email;
      }
    }).catch((error) => {
      const status = document.getElementById("organizer-profile-status");
      if (status) status.textContent = error.message;
      else console.error("Could not load the organizer profile.", error);
    });
  }

  const organizerProfileImageInput = document.getElementById("organizer-profile-image-input");
  if (organizerProfileImageInput && api) {
    organizerProfileImageInput.addEventListener("change", async () => {
      const [file] = organizerProfileImageInput.files;
      if (!file) return;

      const status = document.getElementById("organizer-profile-status");
      if (status) status.textContent = "Uploading image...";

      try {
        if (!await organizerSessionReady) return;
        await api.uploadProfileImage(file);
        applyOrganizerProfileImage(await api.getProfileImage());
        if (status) status.textContent = "Organization logo uploaded.";
        organizerProfileImageInput.value = "";
      } catch (error) {
        if (status) status.textContent = error.message;
      }
    });
  }

  const googleCalendarSettingsStatus = document.getElementById("google-calendar-settings-status");
  const googleCalendarSettingsConnect = document.getElementById("google-calendar-settings-connect");

  if (googleCalendarSettingsStatus && googleCalendarSettingsConnect && api) {
    const calendarResult = new URLSearchParams(window.location.search).get("calendar");
    const callbackNotice = {
      connected: "Google Calendar authentication was refreshed.",
      error: "Google Calendar authorization was not completed. You can try again below.",
      "missing-refresh-token": "Google did not provide a refresh token. Try again, or remove this app from your Google Account access and reconnect."
    }[calendarResult];
    const refreshGoogleCalendarSettings = async () => {
      const { configured, connected } = await api.request("/calendar/status");
      googleCalendarSettingsConnect.disabled = !configured;
      const buttonLabel = !configured
        ? "Google Calendar unavailable"
        : connected ? "Reconnect Google Calendar" : "Connect Google Calendar";
      const connectionMessage = !configured
        ? "Google Calendar authentication is not configured by the platform. Contact the administrator."
        : connected
          ? "Google Calendar credentials are connected. Reconnect here if calendar synchronization reports an authorization problem."
          : "Google Calendar is not connected. Connect your account to restore calendar synchronization.";
      googleCalendarSettingsConnect.textContent = buttonLabel;
      googleCalendarSettingsStatus.textContent = callbackNotice
        ? `${callbackNotice} ${connectionMessage}`
        : connectionMessage;
    };

    googleCalendarSettingsConnect.addEventListener("click", async () => {
      googleCalendarSettingsConnect.disabled = true;
      googleCalendarSettingsStatus.textContent = "Opening Google authorization...";
      try {
        const { authorizationUrl } = await api.request("/calendar/connect");
        window.location.assign(authorizationUrl);
      } catch (error) {
        googleCalendarSettingsStatus.textContent = error.message;
        googleCalendarSettingsConnect.disabled = false;
      }
    });

    organizerSessionReady.then(async (authorized) => {
      if (!authorized) return;
      try {
        await refreshGoogleCalendarSettings();
      } catch (error) {
        googleCalendarSettingsStatus.textContent = error.message;
        googleCalendarSettingsConnect.disabled = true;
      }
    });
  }

  const dashboardBudgetTotal = document.getElementById("overall-budget-total");
  const sponsorBudgetList = document.getElementById("sponsor-budget-list");

  if (dashboardBudgetTotal && sponsorBudgetList && api?.getToken()) {
    const loadDashboardBudgets = async () => {
      const { balance, transactions } = await api.request("/budget/transactions");
      const today = new Date();
      const todayKey = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
      ].join("-");
      const activeApprovedBudgets = transactions.filter((transaction) =>
        transaction.approval_status === "approved" && transaction.end_date >= todayKey
      );
      const currencyAmount = new Intl.NumberFormat("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
      const formatPeso = (amount) => `₱${currencyAmount.format(Number(amount))}`;
      const sponsorBudgets = new Map();

      activeApprovedBudgets.forEach((transaction) => {
        const sponsor = transaction.sponsor_name;
        if (!sponsorBudgets.has(sponsor)) {
          sponsorBudgets.set(sponsor, { amount: 0, plans: [] });
        }

        const sponsorBudget = sponsorBudgets.get(sponsor);
        sponsorBudget.amount += Number(transaction.amount);
        sponsorBudget.plans.push(transaction);
      });

      const title = document.getElementById("overall-budget-title");
      if (title) title.textContent = "Current Budget Balance";
      dashboardBudgetTotal.textContent = formatPeso(balance);
      sponsorBudgetList.replaceChildren();

      if (sponsorBudgets.size === 0) {
        const emptyMessage = document.createElement("li");
        emptyMessage.textContent = "No approved budgets with upcoming end dates.";
        sponsorBudgetList.append(emptyMessage);
        return;
      }

      sponsorBudgets.forEach((budget, sponsor) => {
        const item = document.createElement("li");
        const categories = [...new Set(budget.plans.map((transaction) => transaction.category))].join(", ");
        item.textContent = `${sponsor}: ${formatPeso(budget.amount)} — ${categories}`;
        sponsorBudgetList.append(item);
      });
    };

    loadDashboardBudgets().catch((error) => {
      dashboardBudgetTotal.textContent = `Could not load budget data: ${error.message}`;
      sponsorBudgetList.replaceChildren();
    });
  }

  const approvalChartContainer = document.getElementById("monthly-approval-chart");
  const activityChartContainer = document.getElementById("monthly-sponsorship-chart");
  const dashboardHistoryRows = document.getElementById("dashboard-history-rows");
  const dashboardReportStatus = document.getElementById("dashboard-report-status");
  const dashboardExcelButton = document.getElementById("dashboard-export-excel");

  if (approvalChartContainer && activityChartContainer && dashboardHistoryRows
    && dashboardReportStatus && dashboardExcelButton && api?.getToken()) {
    const svgNamespace = "http://www.w3.org/2000/svg";
    const svgElement = (name, attributes = {}) => {
      const element = document.createElementNS(svgNamespace, name);
      Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
      return element;
    };
    const showChartMessage = (container, message) => {
      const text = document.createElement("p");
      text.className = "dashboard-chart-empty";
      text.textContent = message;
      container.replaceChildren(text);
    };
    const getMonthLabel = (month) => new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, {
      month: "short"
    });

    const renderApprovalChart = (months) => {
      if (!months.some((month) => month.approvalRate !== null)) {
        showChartMessage(approvalChartContainer, "No decided applications in the past 12 months.");
        return;
      }

      const svg = svgElement("svg", {
        viewBox: "0 0 600 250",
        role: "img",
        "aria-label": "Monthly approval rate for the past 12 months"
      });
      const left = 42;
      const right = 590;
      const top = 18;
      const bottom = 198;
      const step = (right - left) / Math.max(1, months.length - 1);
      [0, 0.5, 1].forEach((rate) => {
        const y = bottom - rate * (bottom - top);
        svg.append(svgElement("line", {
          x1: left,
          x2: right,
          y1: y,
          y2: y,
          stroke: "#d8dee0",
          "stroke-width": 1
        }));
        const label = svgElement("text", {
          x: left - 8,
          y: y + 4,
          "text-anchor": "end",
          fill: "#52636a",
          "font-size": 11
        });
        label.textContent = `${Math.round(rate * 100)}%`;
        svg.append(label);
      });

      const points = months
        .map((month, index) => month.approvalRate === null
          ? null
          : {
            x: left + index * step,
            y: bottom - month.approvalRate * (bottom - top),
            month
          });
      let segment = [];
      const appendSegment = () => {
        if (segment.length > 1) {
          svg.append(svgElement("polyline", {
            points: segment.map(({ x, y }) => `${x},${y}`).join(" "),
            fill: "none",
            stroke: "#093349",
            "stroke-width": 3,
            "stroke-linecap": "round",
            "stroke-linejoin": "round"
          }));
        }
        segment.forEach(({ x, y, month }) => {
          const point = svgElement("circle", {
            cx: x,
            cy: y,
            r: 4,
            fill: "#bf8d50",
            stroke: "#093349",
            "stroke-width": 2
          });
          point.append(svgElement("title"));
          point.firstChild.textContent = `${getMonthLabel(month.month)}: ${Math.round(month.approvalRate * 100)}%`;
          svg.append(point);
        });
        segment = [];
      };
      points.forEach((point, index) => {
        if (point) segment.push(point);
        else appendSegment();
        if (index === points.length - 1) appendSegment();
      });

      months.forEach((month, index) => {
        if (index % 2 !== 0 && index !== months.length - 1) return;
        const label = svgElement("text", {
          x: left + index * step,
          y: 226,
          "text-anchor": "middle",
          fill: "#52636a",
          "font-size": 11
        });
        label.textContent = getMonthLabel(month.month);
        svg.append(label);
      });
      approvalChartContainer.replaceChildren(svg);
    };

    const renderActivityChart = (months) => {
      if (!months.some((month) => month.submitted > 0)) {
        showChartMessage(activityChartContainer, "No sponsorship applications in the past 12 months.");
        return;
      }

      const svg = svgElement("svg", {
        viewBox: "0 0 600 250",
        role: "img",
        "aria-label": "Monthly sponsorship applications by status for the past 12 months"
      });
      const left = 40;
      const right = 590;
      const top = 18;
      const bottom = 198;
      const maxCount = Math.max(1, ...months.map((month) => month.submitted));
      const tickStep = Math.max(1, Math.ceil(maxCount / 4));
      const axisMax = Math.max(tickStep, Math.ceil(maxCount / tickStep) * tickStep);
      const scale = (bottom - top) / axisMax;
      const step = (right - left) / months.length;
      for (let value = 0; value <= axisMax; value += tickStep) {
        const y = bottom - value * scale;
        svg.append(svgElement("line", {
          x1: left,
          x2: right,
          y1: y,
          y2: y,
          stroke: "#d8dee0",
          "stroke-width": 1
        }));
        const label = svgElement("text", {
          x: left - 8,
          y: y + 4,
          "text-anchor": "end",
          fill: "#52636a",
          "font-size": 11
        });
        label.textContent = String(value);
        svg.append(label);
      }

      months.forEach((month, index) => {
        const x = left + index * step + step * 0.2;
        const width = step * 0.6;
        let y = bottom;
        [
          { value: month.approved, color: "#093349" },
          { value: month.rejected, color: "#c08e54" },
          { value: month.pending, color: "#9caeb5" }
        ].forEach(({ value, color }) => {
          if (!value) return;
          const height = value * scale;
          y -= height;
          svg.append(svgElement("rect", {
            x,
            y,
            width,
            height,
            fill: color,
            rx: 2
          }));
        });
        if (index % 2 === 0 || index === months.length - 1) {
          const label = svgElement("text", {
            x: left + index * step + step / 2,
            y: 226,
            "text-anchor": "middle",
            fill: "#52636a",
            "font-size": 11
          });
          label.textContent = getMonthLabel(month.month);
          svg.append(label);
        }
      });
      activityChartContainer.replaceChildren(svg);
    };

    const renderDashboardHistory = (history) => {
      dashboardHistoryRows.replaceChildren();
      if (history.length === 0) {
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 4;
        message.textContent = "No sponsorship applications have been submitted.";
        row.append(message);
        dashboardHistoryRows.append(row);
        return;
      }

      history.forEach((application) => {
        const row = document.createElement("tr");
        const status = application.archive_reason === "pending_timeout"
          ? "Flagged — Pending"
          : application.archived_date
            ? `Archived — ${application.status[0].toUpperCase()}${application.status.slice(1)}`
            : application.status[0].toUpperCase() + application.status.slice(1);
        [
          application.company_name || application.representative_name || "Sponsor",
          new Date(`${application.submitted_date}T00:00:00`).toLocaleDateString(),
          application.category,
          status
        ].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        });
        dashboardHistoryRows.append(row);
      });
    };

    const loadDashboardReport = async () => {
      dashboardExcelButton.disabled = true;
      try {
        const { months, history } = await api.request("/dashboard/report");
        renderApprovalChart(months);
        renderActivityChart(months);
        renderDashboardHistory(history);
        dashboardReportStatus.textContent = "";
        dashboardExcelButton.disabled = false;
      } catch (error) {
        showChartMessage(approvalChartContainer, "Could not load approval-rate data.");
        showChartMessage(activityChartContainer, "Could not load sponsorship activity.");
        dashboardHistoryRows.replaceChildren();
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 4;
        message.textContent = `Could not load sponsorship history: ${error.message}`;
        row.append(message);
        dashboardHistoryRows.append(row);
        dashboardReportStatus.textContent = error.message;
      }
    };

    dashboardExcelButton.addEventListener("click", async () => {
      dashboardExcelButton.disabled = true;
      dashboardReportStatus.textContent = "Preparing Excel report...";
      try {
        const file = await api.download("/dashboard/report.xlsx");
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = "amity-greens-dashboard-report.xlsx";
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        dashboardReportStatus.textContent = "Excel report downloaded.";
      } catch (error) {
        dashboardReportStatus.textContent = `Could not download Excel report: ${error.message}`;
      } finally {
        dashboardExcelButton.disabled = false;
      }
    });

    loadDashboardReport();
  }

  const budgetTransactionForm = document.getElementById("budget-transaction-form");

  if (budgetTransactionForm && api?.getToken()) {
    const budgetTransactionToggle = document.getElementById("budget-transaction-toggle");
    const budgetTransactionDetails = document.getElementById("budget-transaction-details");
    const budgetTransactionCard = budgetTransactionForm.closest(".budget-ledger-card");
    const balanceLabel = document.getElementById("budget-current-balance");
    const transactionRows = document.getElementById("budget-history-rows");
    const upcomingBudgetRows = document.getElementById("upcoming-budget-rows");
    const transactionStatus = document.getElementById("budget-transaction-status");
    const transactionDateInput = document.getElementById("budget-transaction-date");
    const transactionEndDateInput = document.getElementById("budget-transaction-end-date");
    const transactionSubmitButton = budgetTransactionForm.querySelector('button[type="submit"]');
    const transactionSponsorInput = document.getElementById("budget-transaction-sponsor");
    const transactionDescriptionInput = document.getElementById("budget-transaction-description");
    const budgetSponsorSuggestions = document.getElementById("budget-approved-sponsor-suggestions");
    const budgetSponsorSuggestionsStatus = document.getElementById("budget-approved-sponsor-suggestions-status");
    let approvedBudgetSponsorNames = [];
    let activeBudgetSponsorSuggestion = -1;
    const currencyAmount = new Intl.NumberFormat("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const formatPeso = (amount) => `₱${currencyAmount.format(Number(amount))}`;
    const setBudgetTransactionExpanded = (expanded) => {
      budgetTransactionDetails.classList.toggle("is-expanded", expanded);
      budgetTransactionDetails.setAttribute("aria-hidden", String(!expanded));
      budgetTransactionDetails.inert = !expanded;
      budgetTransactionToggle.setAttribute("aria-expanded", String(expanded));
      budgetTransactionToggle.setAttribute(
        "aria-label",
        `${expanded ? "Hide" : "Show"} budget transaction details`
      );
    };
    budgetTransactionToggle.addEventListener("click", () => {
      setBudgetTransactionExpanded(!budgetTransactionDetails.classList.contains("is-expanded"));
    });
    budgetTransactionCard.addEventListener("click", (clickEvent) => {
      if (clickEvent.target.closest("form, button, input, select, textarea, a, [role='option']")) return;
      setBudgetTransactionExpanded(!budgetTransactionDetails.classList.contains("is-expanded"));
    });
    const today = new Date();
    transactionDateInput.value = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0")
    ].join("-");
    transactionEndDateInput.value = transactionDateInput.value;
    transactionEndDateInput.min = transactionDateInput.value;
    const hideBudgetSponsorSuggestions = () => {
      budgetSponsorSuggestions.hidden = true;
      transactionSponsorInput.setAttribute("aria-expanded", "false");
      transactionSponsorInput.removeAttribute("aria-activedescendant");
      activeBudgetSponsorSuggestion = -1;
    };

    const renderBudgetSponsorSuggestions = () => {
      const query = transactionSponsorInput.value.trim().toLowerCase();
      const matches = approvedBudgetSponsorNames.filter((name) => name.toLowerCase().includes(query));
      budgetSponsorSuggestions.replaceChildren();

      matches.forEach((name, index) => {
        const option = document.createElement("button");
        option.type = "button";
        option.id = `budget-approved-sponsor-option-${index}`;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(index === activeBudgetSponsorSuggestion));
        option.dataset.sponsorName = name;
        option.textContent = name;
        budgetSponsorSuggestions.append(option);
      });

      budgetSponsorSuggestions.hidden = matches.length === 0;
      transactionSponsorInput.setAttribute("aria-expanded", String(matches.length > 0));
      if (matches.length === 0) {
        transactionSponsorInput.removeAttribute("aria-activedescendant");
      }
    };

    const loadBudgetSponsorSuggestions = async () => {
      try {
        const pageSize = 100;
        const firstPage = await api.request(`/applications?status=approved&page=1&pageSize=${pageSize}`);
        const applications = [...firstPage.applications];
        for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
          const result = await api.request(`/applications?status=approved&page=${page}&pageSize=${pageSize}`);
          applications.push(...result.applications);
        }
        approvedBudgetSponsorNames = [...new Set(applications
          .map((application) => application.company_name || application.representative_name || application.sponsor_email)
          .filter((name) => typeof name === "string" && name.trim())
          .map((name) => name.trim()))];
        budgetSponsorSuggestionsStatus.textContent = approvedBudgetSponsorNames.length ? "" : "No approved sponsors found.";
        if (document.activeElement === transactionSponsorInput) renderBudgetSponsorSuggestions();
      } catch (error) {
        budgetSponsorSuggestionsStatus.textContent = `Could not load approved sponsor suggestions: ${error.message}`;
      }
    };

    transactionSponsorInput.addEventListener("input", () => {
      activeBudgetSponsorSuggestion = -1;
      renderBudgetSponsorSuggestions();
    });
    transactionSponsorInput.addEventListener("click", renderBudgetSponsorSuggestions);
    transactionSponsorInput.addEventListener("blur", () => {
      window.setTimeout(hideBudgetSponsorSuggestions, 120);
    });
    transactionSponsorInput.addEventListener("keydown", (keyEvent) => {
      const options = budgetSponsorSuggestions.querySelectorAll('[role="option"]');
      if (keyEvent.key === "Escape" && !budgetSponsorSuggestions.hidden) {
        keyEvent.preventDefault();
        hideBudgetSponsorSuggestions();
        return;
      }
      if (keyEvent.key === "ArrowDown") {
        keyEvent.preventDefault();
        activeBudgetSponsorSuggestion = options.length
          ? (activeBudgetSponsorSuggestion + 1) % options.length
          : -1;
      } else if (keyEvent.key === "ArrowUp") {
        keyEvent.preventDefault();
        activeBudgetSponsorSuggestion = options.length
          ? (activeBudgetSponsorSuggestion - 1 + options.length) % options.length
          : -1;
      } else if (keyEvent.key === "Enter" && !budgetSponsorSuggestions.hidden && activeBudgetSponsorSuggestion >= 0) {
        keyEvent.preventDefault();
        transactionSponsorInput.value = options[activeBudgetSponsorSuggestion].dataset.sponsorName;
        hideBudgetSponsorSuggestions();
        return;
      } else {
        return;
      }

      options.forEach((option, index) => {
        option.setAttribute("aria-selected", String(index === activeBudgetSponsorSuggestion));
      });
      const activeOption = options[activeBudgetSponsorSuggestion];
      if (activeOption) {
        transactionSponsorInput.setAttribute("aria-activedescendant", activeOption.id);
        activeOption.scrollIntoView({ block: "nearest" });
      } else {
        transactionSponsorInput.removeAttribute("aria-activedescendant");
      }
    });
    budgetSponsorSuggestions.addEventListener("mousedown", (mouseEvent) => mouseEvent.preventDefault());
    budgetSponsorSuggestions.addEventListener("click", (clickEvent) => {
      const option = clickEvent.target.closest('[role="option"]');
      if (!option) return;
      transactionSponsorInput.value = option.dataset.sponsorName;
      hideBudgetSponsorSuggestions();
      transactionSponsorInput.focus();
    });
    loadBudgetSponsorSuggestions();

    const renderBudgetHistory = (transactions) => {
      transactionRows.replaceChildren();

      if (transactions.length === 0) {
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 4;
        message.textContent = "No budget plans have been recorded.";
        row.append(message);
        transactionRows.append(row);
        return;
      }

      transactions.forEach((transaction) => {
        const row = document.createElement("tr");
        const date = document.createElement("td");
        const sponsor = document.createElement("td");
        const category = document.createElement("td");
        const amount = document.createElement("td");
        const startDate = new Date(`${transaction.transaction_date}T00:00:00`).toLocaleDateString();
        const endDate = new Date(`${transaction.end_date}T00:00:00`).toLocaleDateString();
        date.textContent = transaction.transaction_date === transaction.end_date
          ? startDate
          : `${startDate} – ${endDate}`;
        sponsor.textContent = transaction.sponsor_name;
        category.textContent = transaction.category;
        amount.className = "budget-history-amount";
        amount.textContent = formatPeso(transaction.amount);
        row.append(date, sponsor, category, amount);
        transactionRows.append(row);
      });
    };

    const renderUpcomingBudgets = (events) => {
      upcomingBudgetRows.replaceChildren();
      const todayKey = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
      ].join("-");
      const upcomingBudgets = events
        .filter((event) => event.location && (event.all_day === true || event.all_day === 1 || event.all_day === "1"))
        .filter((event) => event.end_date >= todayKey)
        .sort((first, second) => first.start_date.localeCompare(second.start_date));

      if (upcomingBudgets.length === 0) {
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 4;
        message.textContent = "No upcoming calendar budgets have been added.";
        row.append(message);
        upcomingBudgetRows.append(row);
        return;
      }

      upcomingBudgets.forEach((event) => {
        const row = document.createElement("tr");
        const date = document.createElement("td");
        const sponsor = document.createElement("td");
        const category = document.createElement("td");
        const budget = document.createElement("td");
        const startDate = new Date(`${event.start_date}T00:00:00`);
        const endDate = new Date(`${event.end_date}T00:00:00`);
        const formattedStart = startDate.toLocaleDateString();
        const formattedEnd = endDate.toLocaleDateString();
        date.textContent = event.start_date === event.end_date
          ? formattedStart
          : `${formattedStart} – ${formattedEnd}`;
        sponsor.textContent = event.summary;
        category.textContent = event.category || "Uncategorized";
        budget.textContent = event.location.startsWith("₱")
          ? event.location
          : `₱${event.location}`;
        row.append(date, sponsor, category, budget);
        upcomingBudgetRows.append(row);
      });
    };

    const loadUpcomingBudgets = async () => {
      try {
        const { events } = await api.request("/calendar/events");
        renderUpcomingBudgets(events);
      } catch (error) {
        upcomingBudgetRows.replaceChildren();
        const row = document.createElement("tr");
        const message = document.createElement("td");
        message.colSpan = 4;
        message.textContent = `Could not load upcoming budgets: ${error.message}`;
        row.append(message);
        upcomingBudgetRows.append(row);
      }
    };

    const loadBudgetLedger = async () => {
      balanceLabel.textContent = "₱0.00";
      transactionRows.replaceChildren();
      const { balance, transactions } = await api.request("/budget/transactions");
      balanceLabel.textContent = formatPeso(balance);
      renderBudgetHistory(transactions);
      return transactions;
    };

    loadBudgetLedger().catch((error) => {
      balanceLabel.textContent = "₱0.00";
      transactionRows.replaceChildren();
    });
    loadUpcomingBudgets();

    const resetBudgetForm = () => {
      budgetTransactionForm.reset();
      transactionDateInput.value = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
      ].join("-");
      transactionEndDateInput.value = transactionDateInput.value;
      transactionEndDateInput.min = transactionDateInput.value;
    };

    transactionDateInput.addEventListener("change", () => {
      transactionEndDateInput.min = transactionDateInput.value;
      if (transactionEndDateInput.value < transactionDateInput.value) {
        transactionEndDateInput.value = transactionDateInput.value;
      }
    });
    budgetTransactionForm.addEventListener("submit", async (submitEvent) => {
      submitEvent.preventDefault();
      transactionStatus.textContent = "";
      transactionSubmitButton.disabled = true;
      const formData = new FormData(budgetTransactionForm);

      try {
        const result = await api.request("/budget/transactions", {
          method: "POST",
          body: JSON.stringify({
            sponsorName: formData.get("sponsorName"),
            category: formData.get("category"),
            amount: formData.get("amount"),
            transactionDate: formData.get("transactionDate"),
            endsAtDate: formData.get("endsAtDate"),
            description: formData.get("description")
          })
        });
        resetBudgetForm();
        await Promise.all([loadBudgetLedger(), loadUpcomingBudgets()]);
        transactionStatus.textContent = "";
      } catch (error) {
        transactionStatus.textContent = error.message;
      } finally {
        transactionSubmitButton.disabled = false;
      }
    });
  }

  document.addEventListener("click", (event) => {
    const redirectTarget = event.target.closest("[data-redirect], .review");

    if (!redirectTarget) {
      return;
    }

    if (redirectTarget.matches("#accept, #reject")) {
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

  const applicationTable = document.getElementById("application-table");

  if (applicationTable && api?.getToken()) {
    const searchInput = document.getElementById("application-search");
    const archiveFilter = document.getElementById("application-archive");
    const statusFilter = document.getElementById("application-status");
    const categoryFilter = document.getElementById("application-category");
    const dateFilter = document.getElementById("application-date");
    const pageStatus = document.getElementById("application-page-status");
    const pageNumbers = document.getElementById("application-page-numbers");
    const previousButton = document.getElementById("application-previous");
    const nextButton = document.getElementById("application-next");
    const requestedStatus = new URLSearchParams(window.location.search).get("status");
    if (statusFilter && ["pending", "approved", "rejected"].includes(requestedStatus)) {
      statusFilter.value = requestedStatus;
    }
    let currentPage = 1;
    let totalPages = 1;
    let searchTimeout;

    const renderPageNumbers = () => {
      if (!pageNumbers) return;

      pageNumbers.replaceChildren();
      const startPage = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
      const endPage = Math.min(totalPages, startPage + 4);
      const visiblePages = [];

      if (startPage > 1) {
        visiblePages.push(1);
        if (startPage > 2) visiblePages.push(null);
      }
      for (let page = startPage; page <= endPage; page += 1) {
        visiblePages.push(page);
      }
      if (endPage < totalPages) {
        if (endPage < totalPages - 1) visiblePages.push(null);
        visiblePages.push(totalPages);
      }

      visiblePages.forEach((page) => {
        if (page === null) {
          const ellipsis = document.createElement("span");
          ellipsis.textContent = "…";
          ellipsis.setAttribute("aria-hidden", "true");
          pageNumbers.append(ellipsis);
          return;
        }

        const pageButton = document.createElement("button");
        pageButton.type = "button";
        pageButton.className = "application-page-number";
        pageButton.textContent = String(page);
        pageButton.setAttribute("aria-label", `Go to page ${page}`);
        if (page === currentPage) {
          pageButton.setAttribute("aria-current", "page");
        }
        pageButton.addEventListener("click", () => {
          currentPage = page;
          loadApplications().catch((error) => alert(error.message));
        });
        pageNumbers.append(pageButton);
      });
    };

    const loadApplications = async () => {
      const parameters = new URLSearchParams({ page: String(currentPage), pageSize: "7" });
      const search = searchInput?.value.trim();

      if (search) parameters.set("search", search);
      if (archiveFilter?.value) parameters.set("archive", archiveFilter.value);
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
          if (application.archived_at) {
            statusCell.dataset.archived = "true";
            const archiveDate = new Date(application.archived_at).toLocaleDateString();
            statusCell.title = `Archived ${archiveDate}. This application remains in history.`;
          }
          if (application.status === "approved") {
            statusCell.textContent = application.archived_at ? "Archived — Accepted" : "Accepted";
            statusCell.setAttribute("aria-label", application.archived_at ? "Archived, accepted" : "Accepted");
          } else if (application.status === "rejected") {
            statusCell.textContent = application.archived_at ? "Archived — Rejected" : "Rejected";
            statusCell.setAttribute("aria-label", application.archived_at ? "Archived, rejected" : "Rejected");
          } else if (application.archive_reason === "pending_timeout") {
            statusCell.textContent = "Flagged — Pending";
            statusCell.setAttribute("aria-label", "Flagged pending application archived after 30 days");
          } else {
            statusCell.textContent = "Pending";
            statusCell.setAttribute("aria-label", "Pending");
          }
          reviewButton.className = "review";
          reviewButton.type = "button";
          reviewButton.dataset.applicationId = application.id;
          reviewButton.dataset.redirect = "Review-application.html";
          reviewButton.textContent = application.archived_at ? "View history" : "Review";
          actionCell.append(reviewButton);
          row.append(sponsorCell, categoryCell, dateCell, statusCell, actionCell);
          applicationTable.append(row);
        });
      }

      const count = document.querySelector(".app-count");
      if (count) count.textContent = pagination.totalItems;
      if (pageStatus) pageStatus.textContent = `Page ${currentPage} of ${totalPages}`;
      renderPageNumbers();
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
    [archiveFilter, statusFilter, categoryFilter, dateFilter].filter(Boolean).forEach((filter) => {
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
    const acceptedScheduleLink = document.getElementById("accepted-schedule-link");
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
        setField("status", application.archive_reason === "pending_timeout"
          ? "Flagged — pending for 30 days"
          : application.archived_at
            ? `Archived — ${application.status}`
            : application.status);
        setField("submitted", new Date(application.submitted_at).toLocaleDateString());
        setField("details", application.details);
        setField("budget", application.budget_reference);
        if (application.has_budget_outline) {
          const budgetField = reviewPanel.querySelector('[data-application-field="budget"]');
          if (budgetField) {
            const previewButton = document.createElement("button");
            previewButton.type = "button";
            previewButton.className = "review-budget-preview";
            const displayName = application.budget_reference || "supporting-document";
            const extension = displayName.split(".").pop().toLowerCase();
            const mimeType = (application.budget_outline_mime_type || "").toLowerCase();
            const canPreviewInBrowser = mimeType === "application/pdf"
              || mimeType.startsWith("image/")
              || ["pdf", "png", "jpg", "jpeg", "webp"].includes(extension);
            previewButton.textContent = canPreviewInBrowser ? "View" : "Download";
            const previewStatus = document.createElement("span");
            previewStatus.className = "review-budget-preview-status";
            previewStatus.setAttribute("role", "status");
            previewStatus.setAttribute("aria-live", "polite");
            previewStatus.hidden = true;
            previewButton.addEventListener("click", async () => {
              const previewWindow = canPreviewInBrowser ? window.open("about:blank", "_blank") : null;
              if (canPreviewInBrowser && !previewWindow) {
                previewStatus.hidden = false;
                previewStatus.textContent = "Allow pop-ups to view this file.";
                return;
              }

              previewButton.disabled = true;
              previewStatus.hidden = true;
              previewStatus.textContent = "";

              try {
                const filePath = `/applications/${encodeURIComponent(applicationId)}/budget-outline`;
                const file = await api.download(filePath);
                const fileMimeType = file.type.toLowerCase();
                const isPreviewable = fileMimeType === "application/pdf"
                  || fileMimeType.startsWith("image/")
                  || canPreviewInBrowser;
                if (previewWindow && isPreviewable) {
                  if (previewWindow.closed) return;
                  const previewObjectUrl = URL.createObjectURL(file);
                  previewWindow.location.replace(previewObjectUrl);
                  const cleanupTimer = window.setInterval(() => {
                    if (previewWindow.closed) {
                      window.clearInterval(cleanupTimer);
                      URL.revokeObjectURL(previewObjectUrl);
                    }
                  }, 1000);
                } else {
                  const downloadUrl = URL.createObjectURL(file);
                  const downloadLink = document.createElement("a");
                  downloadLink.href = downloadUrl;
                  downloadLink.download = displayName;
                  document.body.append(downloadLink);
                  downloadLink.click();
                  downloadLink.remove();
                  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
                  if (previewWindow) previewWindow.close();
                  previewStatus.hidden = false;
                  previewStatus.textContent = "Download started.";
                }
              } catch (error) {
                previewWindow?.close();
                previewStatus.hidden = false;
                previewStatus.textContent = `Could not load the supporting document: ${error.message}`;
              } finally {
                previewButton.disabled = false;
              }
            });
            budgetField.append(document.createTextNode(" "), previewButton, previewStatus);
          }
        }
        clearReviewLoading();

        const archiveNotice = document.getElementById("application-archive-notice");
        if (application.archived_at && archiveNotice) {
          archiveNotice.hidden = false;
          archiveNotice.textContent = application.archive_reason === "pending_timeout"
            ? "Flagged and archived after remaining pending for 30 days. This application is retained in history."
            : "Archived 30 days after the decision. This application is retained in history.";
        }

        if (application.archived_at) {
          if (decisionPanel) decisionPanel.hidden = true;
          if (acceptedState) acceptedState.hidden = application.status !== "approved";
          if (rejectedState) rejectedState.hidden = application.status !== "rejected";
        }

        if (application.status === "approved" || application.status === "rejected") {
          if (decisionPanel) decisionPanel.hidden = true;
          if (acceptedState) acceptedState.hidden = application.status !== "approved";
          if (rejectedState) rejectedState.hidden = application.status !== "rejected";
          if (acceptedScheduleLink && application.status === "approved") {
            acceptedScheduleLink.href = `schedule-availability.html?applicationId=${encodeURIComponent(application.id)}`;
            acceptedScheduleLink.hidden = Boolean(application.archived_at);
          }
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
    const eventForm = document.getElementById("calendar-event-form");
    const eventSummaryInput = document.getElementById("calendar-event-summary");
    const eventStartDateInput = document.getElementById("calendar-event-start-date");
    const eventEndDateInput = document.getElementById("calendar-event-end-date");
    const eventCategoryInput = document.getElementById("calendar-event-category");
    const eventLocationInput = document.getElementById("calendar-event-location");
    const eventDescriptionInput = document.getElementById("calendar-event-description");
    const eventFormStatus = document.getElementById("calendar-event-form-status");
    const eventSubmitButton = eventForm.querySelector('button[type="submit"]');
    const eventPopup = document.getElementById("calendar-event-popup");
    const eventPopupTitle = document.getElementById("calendar-event-popup-title");
    const eventCancelButton = document.getElementById("calendar-event-cancel");
    const nextEventPanel = document.querySelector(".next-event");
    const upcomingMeetingPanel = document.querySelector(".upcoming-meeting");
    const allEvents = [];
    let editingBudgetEventId = null;
    const today = new Date();
    let displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    let selectedDateKey = toCalendarDateKey(today);
    document.body.append(eventPopup);

    const positionEventPopup = () => {
      if (eventPopup.hidden) return;

      const selectedDayButton = calendarGrid.querySelector('.calendar-day-button[aria-pressed="true"]');
      if (!selectedDayButton) return;

      const anchor = selectedDayButton.getBoundingClientRect();
      const popup = eventPopup.getBoundingClientRect();
      const margin = 12;
      const gap = 8;
      const left = Math.max(margin, Math.min(
        anchor.left + (anchor.width - popup.width) / 2,
        window.innerWidth - popup.width - margin
      ));
      const belowTop = anchor.bottom + gap;
      const top = belowTop + popup.height <= window.innerHeight - margin
        ? belowTop
        : Math.max(margin, anchor.top - popup.height - gap);

      eventPopup.style.left = `${left}px`;
      eventPopup.style.top = `${top}px`;
    };

    const closeEventPopup = (restoreFocus = false) => {
      eventPopup.hidden = true;
      if (restoreFocus) {
        calendarGrid.querySelector('.calendar-day-button[aria-pressed="true"]')?.focus();
      }
    };

    const openEventPopup = (eventToEdit = null) => {
      eventForm.reset();
      eventFormStatus.textContent = "";
      eventSummaryInput.setCustomValidity("");
      eventStartDateInput.setCustomValidity("");
      eventEndDateInput.setCustomValidity("");
      eventCategoryInput.setCustomValidity("");
      editingBudgetEventId = eventToEdit?.id || null;
      eventPopupTitle.textContent = editingBudgetEventId ? "Edit budget plan" : "Add event";
      eventSubmitButton.textContent = editingBudgetEventId ? "Move event" : "Add event";
      eventStartDateInput.value = selectedDateKey;
      eventStartDateInput.min = selectedDateKey;
      eventEndDateInput.min = eventStartDateInput.value;
      eventEndDateInput.value = selectedDateKey;
      if (eventToEdit) {
        eventSummaryInput.value = eventToEdit.summary;
        eventCategoryInput.value = eventToEdit.category || "";
        eventLocationInput.value = String(eventToEdit.budget_amount || eventToEdit.location || "").replace(/^₱/, "");
        eventDescriptionInput.value = eventToEdit.description || "";
        eventStartDateInput.value = getEventStartDateKey(eventToEdit);
        eventStartDateInput.min = toCalendarDateKey(today);
        eventEndDateInput.min = eventStartDateInput.value;
        eventEndDateInput.value = eventToEdit.end_date || selectedDateKey;
      }
      eventPopup.hidden = false;
      positionEventPopup();
      eventSummaryInput.focus();
    };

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

    const dateFromKey = (dateKey) => {
      const [year, month, day] = dateKey.split("-").map(Number);
      return new Date(year, month - 1, day);
    };

    const getEventDateKey = (dateValue) => String(dateValue).slice(0, 10);

    const isAllDayEvent = (event) => event.all_day === true || event.all_day === 1 || event.all_day === "1";
    const isMeetingEvent = (event) => Boolean(event.application_id);
    const getEventStartDateKey = (event) => event.start_date || getEventDateKey(event.starts_at);
    const getEventEndDateKey = (event) => event.end_date || getEventDateKey(event.ends_at);
    const getTimedEventLastDateKey = (event) => {
      const endDate = new Date(event.ends_at);
      if (Number.isNaN(endDate.getTime())) return "";
      if (endDate.getHours() === 0 && endDate.getMinutes() === 0 && endDate.getSeconds() === 0) {
        endDate.setDate(endDate.getDate() - 1);
      }
      return toCalendarDateKey(endDate);
    };

    const formatDateKey = (dateKey, options = { month: "short", day: "numeric" }) =>
      dateFromKey(dateKey).toLocaleDateString(undefined, options);

    const getEventsForDate = (dateKey) => {
      const search = searchInput?.value.trim().toLowerCase() || "";

      return allEvents.filter((event) => {
        const startsAt = new Date(event.starts_at);
        const endDateKey = isAllDayEvent(event)
          ? getEventEndDateKey(event)
          : getTimedEventLastDateKey(event);
        const matchesDate = isAllDayEvent(event)
          ? getEventStartDateKey(event) <= dateKey && dateKey <= endDateKey
          : !Number.isNaN(startsAt.getTime())
            && getEventStartDateKey(event) <= dateKey
            && dateKey <= endDateKey;
        const matchesSearch = !search || `${event.summary} ${event.location || ""}`.toLowerCase().includes(search);
        return matchesDate && matchesSearch;
      }).sort((first, second) => String(first.starts_at).localeCompare(String(second.starts_at)));
    };

    const createEventItem = (event, tooltip = false, dateKey = selectedDateKey) => {
      const item = document.createElement(tooltip ? "li" : "article");
      item.className = tooltip ? "" : "calendar-selected-event";
      item.dataset.eventType = isMeetingEvent(event) ? "meeting" : "event";

      const startsAt = new Date(event.starts_at);
      const startsDateKey = getEventStartDateKey(event);
      const endsDateKey = isAllDayEvent(event)
        ? getEventEndDateKey(event)
        : getTimedEventLastDateKey(event);
      const typeLabel = document.createElement("span");
      typeLabel.className = "calendar-event-type";
      typeLabel.textContent = isMeetingEvent(event) ? "Meeting" : "Event";
      item.append(typeLabel);
      const summary = document.createElement("strong");
      summary.textContent = event.summary;
      item.append(summary);

      if (isAllDayEvent(event)) {
        const dateLabel = document.createElement("span");
        dateLabel.textContent = startsDateKey === endsDateKey
          ? "All day"
          : `All day · ${formatDateKey(startsDateKey)} – ${formatDateKey(endsDateKey)}`;
        item.append(dateLabel);
      } else {
        if (dateKey === startsDateKey) {
          const time = document.createElement("time");
          time.dateTime = startsAt.toISOString();
          time.textContent = startsAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
          item.prepend(time);
        } else {
          const continuation = document.createElement("span");
          continuation.className = "calendar-event-continuation";
          continuation.textContent = "Continues";
          item.append(continuation);
        }
      }

      if (event.location) {
        const location = document.createElement("span");
        location.className = tooltip ? "calendar-tooltip-location" : "";
        const locationValue = isAllDayEvent(event) && !event.location.startsWith("₱")
          ? `₱${event.location}`
          : event.location;
        location.textContent = `${isAllDayEvent(event) ? "Budget" : "Location"}: ${locationValue}`;
        item.append(location);
      }

      if (!tooltip && isAllDayEvent(event)) {
        const approval = document.createElement("span");
        approval.textContent = event.budget_id
          ? (event.approval_status === "approved" ? "Approved budget" : "Pending budget approval")
          : "All-day event";
        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.dataset.calendarEventAction = "edit";
        editButton.dataset.eventId = event.id;
        editButton.textContent = "Move event";
        item.append(approval, editButton);
        if (event.budget_id) {
          const approvalButton = document.createElement("button");
          approvalButton.type = "button";
          approvalButton.dataset.calendarBudgetAction = "approval";
          approvalButton.dataset.budgetId = event.budget_id;
          approvalButton.dataset.nextStatus = event.approval_status === "approved" ? "planned" : "approved";
          approvalButton.textContent = event.approval_status === "approved" ? "Revoke approval" : "Approve budget";
          item.append(approvalButton);
        }
      }

      if (event.ends_at && !isAllDayEvent(event)) {
        const endTime = new Date(event.ends_at);
        const endLabel = document.createElement("span");
        const endDate = toCalendarDateKey(endTime);
        const rangeEnd = endsDateKey === startsDateKey
          ? ""
          : ` ${formatDateKey(endDate, { month: "short", day: "numeric" })}`;
        endLabel.textContent = `Until${rangeEnd} ${endTime.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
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

      events.forEach((event) => selectedEvents.append(createEventItem(event, false, selectedDateKey)));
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
        const meetingCount = events.filter(isMeetingEvent).length;
        const otherEventCount = events.length - meetingCount;
        const dayCell = document.createElement("div");
        dayCell.className = "calendar-day";
        const officeClosed = !isMeetingBusinessDay(dateKey);
        const allDayEvent = events.some(isAllDayEvent);
        if (officeClosed) dayCell.classList.add("calendar-day-office-closed");
        if (allDayEvent) dayCell.classList.add("calendar-day-event-occupied");
        dayCell.dataset.column = String(cellIndex % 7);

        const dayButton = document.createElement("button");
        dayButton.type = "button";
        dayButton.className = "calendar-day-button";
        dayButton.setAttribute("aria-pressed", String(dateKey === selectedDateKey));
        dayButton.setAttribute("aria-haspopup", "dialog");
        dayButton.setAttribute("aria-controls", "calendar-event-popup");
        if (officeClosed) {
          dayButton.setAttribute("aria-description", "The office is closed for meetings Friday through Sunday.");
        }
        if (allDayEvent) {
          dayButton.setAttribute("aria-description", "This date is blocked by an all-day event.");
        }
        const eventSummary = [
          meetingCount ? `${meetingCount} meeting${meetingCount === 1 ? "" : "s"}` : "",
          otherEventCount ? `${otherEventCount} event${otherEventCount === 1 ? "" : "s"}` : ""
        ].filter(Boolean).join(", ");
        dayButton.setAttribute("aria-label", `${formatCalendarDate(date)}${eventSummary ? `, ${eventSummary}` : ", no schedule issued"}`);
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
          markers.append(issuedMark);
          if (meetingCount > 0) {
            const meetingMarker = document.createElement("span");
            meetingMarker.className = "calendar-event-count calendar-event-count-meeting";
            meetingMarker.textContent = String(meetingCount);
            meetingMarker.setAttribute("aria-label", `${meetingCount} meeting${meetingCount === 1 ? "" : "s"}`);
            markers.append(meetingMarker);
          }
          if (otherEventCount > 0) {
            const eventMarker = document.createElement("span");
            eventMarker.className = "calendar-event-count calendar-event-count-event";
            eventMarker.textContent = String(otherEventCount);
            eventMarker.setAttribute("aria-label", `${otherEventCount} event${otherEventCount === 1 ? "" : "s"}`);
            markers.append(eventMarker);
          }
        }
        dayButton.append(markers);
        dayButton.addEventListener("click", () => {
          selectedDateKey = dateKey;
          renderCalendar();
          renderSelectedDate();
          if (allDayEvent) {
            closeEventPopup();
            eventFormStatus.textContent = "This date is occupied by an all-day event. Move or edit that event before scheduling another.";
          } else {
            eventFormStatus.textContent = "";
            openEventPopup();
          }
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
          events.forEach((event) => tooltipList.append(createEventItem(event, true, dateKey)));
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
      date.textContent = isAllDayEvent(event)
        ? `All day · ${formatDateKey(getEventStartDateKey(event), { weekday: "short", month: "short", day: "numeric" })}${getEventEndDateKey(event) > getEventStartDateKey(event)
          ? ` – ${formatDateKey(getEventEndDateKey(event), { weekday: "short", month: "short", day: "numeric" })}`
          : ""}`
        : new Date(event.starts_at).toLocaleString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        });
      if (!isAllDayEvent(event) && getTimedEventLastDateKey(event) > getEventStartDateKey(event)) {
        date.textContent += ` – ${formatDateKey(getTimedEventLastDateKey(event), { weekday: "short", month: "short", day: "numeric" })}`;
      }
      container.append(summary, date);
    };

    const renderUpcomingEvents = () => {
      const futureEvents = allEvents
        .filter((event) => isAllDayEvent(event)
          ? getEventStartDateKey(event) >= toCalendarDateKey(new Date())
          : new Date(event.starts_at) >= new Date())
        .sort((first, second) => new Date(first.starts_at) - new Date(second.starts_at));
      const upcomingInterviews = futureEvents.filter((event) => /interview|meeting/i.test(event.summary));

      renderUpcomingCard(nextEventPanel, futureEvents[0], "No upcoming events");
      renderUpcomingCard(upcomingMeetingPanel, upcomingInterviews[0], "No upcoming interviews");
    };

    const refreshCalendarEvents = async () => {
      const { events } = await api.request("/calendar/events");
      allEvents.splice(0, allEvents.length, ...events);
      renderUpcomingEvents();
      renderCalendar();
      renderSelectedDate();
    };

    selectedEvents.addEventListener("click", async (clickEvent) => {
      const button = clickEvent.target.closest(
        "button[data-calendar-budget-action], button[data-calendar-event-action]"
      );
      if (!button) return;

      if (button.dataset.calendarBudgetAction === "edit") {
        const eventToEdit = allEvents.find((item) => String(item.id) === button.dataset.eventId);
        if (!eventToEdit) {
          eventFormStatus.textContent = "Budget calendar event not found.";
          return;
        }
        selectedDateKey = getEventStartDateKey(eventToEdit);
        const [year, month] = selectedDateKey.split("-").map(Number);
        displayedMonth = new Date(year, month - 1, 1);
        renderCalendar();
        renderSelectedDate();
        openEventPopup(eventToEdit);
        return;
      }

      if (button.dataset.calendarEventAction === "edit") {
        const eventToEdit = allEvents.find((item) => String(item.id) === button.dataset.eventId);
        if (!eventToEdit) {
          eventFormStatus.textContent = "Calendar event not found.";
          return;
        }
        selectedDateKey = getEventStartDateKey(eventToEdit);
        const [year, month] = selectedDateKey.split("-").map(Number);
        displayedMonth = new Date(year, month - 1, 1);
        renderCalendar();
        renderSelectedDate();
        openEventPopup(eventToEdit);
        return;
      }

      button.disabled = true;
      try {
        await api.request(`/budget/transactions/${button.dataset.budgetId}/approval`, {
          method: "PATCH",
          body: JSON.stringify({ approvalStatus: button.dataset.nextStatus })
        });
        await refreshCalendarEvents();
      } catch (error) {
        eventFormStatus.textContent = error.message;
        button.disabled = false;
      }
    });

    eventSummaryInput.addEventListener("input", () => eventSummaryInput.setCustomValidity(""));
    eventStartDateInput.addEventListener("change", () => {
      eventStartDateInput.setCustomValidity("");
      eventEndDateInput.min = eventStartDateInput.value;
      if (eventEndDateInput.value < eventStartDateInput.value) {
        eventEndDateInput.value = eventStartDateInput.value;
      }
    });
    eventCategoryInput.addEventListener("change", () => eventCategoryInput.setCustomValidity(""));
    eventEndDateInput.addEventListener("change", () => {
      eventEndDateInput.setCustomValidity("");
      if (eventEndDateInput.value < eventStartDateInput.value) {
        eventEndDateInput.value = eventStartDateInput.value;
      }
    });
    eventCancelButton.addEventListener("click", () => closeEventPopup(true));
    document.addEventListener("keydown", (keyEvent) => {
      if (keyEvent.key === "Escape" && !eventPopup.hidden) {
        closeEventPopup(true);
      }
    });
    document.addEventListener("click", (clickEvent) => {
      if (eventPopup.hidden || eventPopup.contains(clickEvent.target)) return;
      if (clickEvent.target.closest(".calendar-day-button")) return;
      closeEventPopup();
    });
    window.addEventListener("resize", positionEventPopup);
    window.addEventListener("scroll", positionEventPopup, true);
    eventSubmitButton.disabled = true;
    eventFormStatus.textContent = "Loading scheduled events...";
    eventForm.addEventListener("submit", async (submitEvent) => {
      submitEvent.preventDefault();
      eventFormStatus.textContent = "";

      if (!eventSummaryInput.value.trim()) {
        eventSummaryInput.setCustomValidity("Enter a sponsor name.");
        eventSummaryInput.reportValidity();
        return;
      }

      if (!eventCategoryInput.value) {
        eventCategoryInput.setCustomValidity("Select a sponsorship category.");
        eventCategoryInput.reportValidity();
        return;
      }

      const eventStartDate = eventStartDateInput.value;
      const eventEndDate = eventEndDateInput.value;
      if (!eventStartDate || !eventEndDate || eventEndDate < eventStartDate) {
        eventStartDateInput.setCustomValidity("Choose a valid event start and end date.");
        eventStartDateInput.reportValidity();
        return;
      }

      eventStartDateInput.setCustomValidity("");
      if (eventEndDate < eventStartDate) {
        eventEndDateInput.setCustomValidity("End date must be on or after the selected start date.");
        eventEndDateInput.reportValidity();
        return;
      }

      eventEndDateInput.setCustomValidity("");
      eventCategoryInput.setCustomValidity("");
      const editing = Boolean(editingBudgetEventId);
      const eventBeingEdited = editingBudgetEventId
        ? allEvents.find((event) => String(event.id) === String(editingBudgetEventId))
        : null;
      const eventDatesChanged = Boolean(eventBeingEdited
        && (eventStartDate !== getEventStartDateKey(eventBeingEdited)
          || eventEndDate !== getEventEndDateKey(eventBeingEdited)));
      const eventIncludesNonWeekendDay = (() => {
        const cursor = dateFromKey(eventStartDate);
        const final = dateFromKey(eventEndDate);
        while (cursor <= final) {
          if (isMeetingBusinessDay(toCalendarDateKey(cursor))) return true;
          cursor.setDate(cursor.getDate() + 1);
        }
        return false;
      })();
      if (eventDatesChanged && !await window.amityGreensDialog.confirm(
        `Move this event from ${getEventStartDateKey(eventBeingEdited)}–${getEventEndDateKey(eventBeingEdited)} to ${eventStartDate}–${eventEndDate}? The calendar and budget records will be updated.`
      )) {
        return;
      }
      if (eventIncludesNonWeekendDay && !await window.amityGreensDialog.confirm(
        "Events are preferably scheduled Friday through Sunday. This date range includes another weekday. Schedule the event anyway?"
      )) {
        return;
      }
      eventSubmitButton.disabled = true;

      try {
        await api.request(editing
          ? `/calendar/events/${editingBudgetEventId}`
          : "/calendar/events", {
          method: editing ? "PUT" : "POST",
          body: JSON.stringify(editing ? {
            summary: eventSummaryInput.value.trim(),
            description: eventDescriptionInput.value.trim(),
            amount: eventLocationInput.value.trim(),
            category: eventCategoryInput.value,
            startsAtDate: eventStartDate,
            endsAtDate: eventEndDate
          } : {
            summary: eventSummaryInput.value.trim(),
            description: eventDescriptionInput.value.trim(),
            location: eventLocationInput.value.trim(),
            category: eventCategoryInput.value,
            allDay: true,
            startsAtDate: eventStartDate,
            endsAtDate: eventEndDate
          })
        });

        selectedDateKey = eventStartDate;
        await refreshCalendarEvents();
        closeEventPopup();
      } catch (error) {
        eventFormStatus.textContent = error.message;
      } finally {
        eventSubmitButton.disabled = false;
      }
    });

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

    refreshCalendarEvents().catch((error) => {
      selectedEvents.textContent = error.message;
      eventFormStatus.textContent = error.message;
    }).finally(() => {
      eventSubmitButton.disabled = false;
    });
  }

  const saveAvailabilityButton = document.getElementById("save-availability");
  const calendarStatus = document.getElementById("calendar-connection-status");
  const availabilityDate = document.getElementById("availability-date");
  const availabilityEndDate = document.getElementById("availability-end-date");
  const availabilityCalendarGrid = document.getElementById("availability-calendar-grid");
  const availabilityMonthLabel = document.getElementById("availability-month-label");
  const previousAvailabilityMonthButton = document.getElementById("availability-previous-month");
  const nextAvailabilityMonthButton = document.getElementById("availability-next-month");
  const selectedAvailabilityDateLabel = document.getElementById("availability-selected-date");
  const meetingApplicationStatus = document.getElementById("meeting-application-status");
  const meetingCurrentStatus = document.getElementById("meeting-current-status");
  const cancelSponsorMeetingButton = document.getElementById("cancel-sponsor-meeting");
  const availabilityPublishedDialog = document.getElementById("availability-published-dialog");
  const availabilityPublishedOkButton = document.getElementById("availability-published-ok");
  const linkedApplicationId = new URLSearchParams(window.location.search).get("applicationId");

  if (saveAvailabilityButton && calendarStatus && !linkedApplicationId) {
    saveAvailabilityButton.disabled = true;
    calendarStatus.textContent = "Manage meeting availability from an accepted application’s Review Application page.";
  }

  if (saveAvailabilityButton && calendarStatus && availabilityDate && availabilityEndDate
    && availabilityCalendarGrid && availabilityMonthLabel && previousAvailabilityMonthButton
    && nextAvailabilityMonthButton && selectedAvailabilityDateLabel && linkedApplicationId
    && availabilityPublishedDialog && availabilityPublishedOkButton && api?.getToken()) {
    let linkedApplication = null;
    let linkedMeeting = null;
    let linkedAvailability = [];
    let linkedApplicationReady = false;
    const isAvailabilityAllDayEvent = (event) =>
      event.all_day === true || event.all_day === 1 || event.all_day === "1";
    const availabilityEventStartDate = (event) => event.start_date || String(event.starts_at).slice(0, 10);
    const availabilityEventEndDate = (event) => event.end_date || String(event.ends_at).slice(0, 10);
    let availabilityCalendarEvents = [];
    let availabilityEventsReady = false;
    let availabilityEventsError = "";
    let availabilitySelectionError = "";
    const [todayYear, todayMonth, todayDay] = getManilaDateKey(new Date()).split("-").map(Number);
    const today = new Date(todayYear, todayMonth - 1, todayDay);
    const toAvailabilityDateKey = (date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
    const todayKey = toAvailabilityDateKey(today);
    availabilityDate.value = "";
    availabilityEndDate.value = "";
    let displayedAvailabilityMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    const isUnavailableMeetingDate = (dateKey) =>
      !isMeetingBusinessDay(dateKey)
      || availabilityCalendarEvents.some((event) =>
        isAvailabilityAllDayEvent(event)
        && availabilityEventStartDate(event) <= dateKey
        && dateKey <= availabilityEventEndDate(event)
      );
    const isUnavailableMeetingRange = (startKey, endKey) =>
      getDateKeysInRange(startKey, endKey).find(isUnavailableMeetingDate) || "";
    const hasScheduleConflict = (startsAt, endsAt, excludedId = null) =>
      availabilityCalendarEvents.find((event) => {
        if (String(event.id) === String(excludedId)) return false;
        if (String(event.availability_application_id) === String(linkedApplicationId)) return false;
        if (isAvailabilityAllDayEvent(event)) {
          const lastOccupiedInstant = new Date(endsAt.getTime() - 1);
          return availabilityEventStartDate(event) <= getManilaDateKey(lastOccupiedInstant)
            && availabilityEventEndDate(event) >= getManilaDateKey(startsAt);
        }
        const eventStartsAt = new Date(event.starts_at);
        const eventEndsAt = new Date(event.ends_at);
        return startsAt < eventEndsAt && endsAt > eventStartsAt;
      });
    const updateAvailabilityTimeChoices = () => {
      if (!availabilityEventsReady) return;
      const startKey = availabilityDate.value;
      const endKey = availabilityEndDate.value || startKey;
      document.querySelectorAll(".timeslot input").forEach((checkbox) => {
        checkbox.disabled = false;
        checkbox.title = "";
        if (!startKey) {
          return;
        }
        if (!endKey || isUnavailableMeetingRange(startKey, endKey)) {
          checkbox.disabled = true;
          checkbox.title = "Meetings and availability are Monday–Thursday only; all-day event dates are blocked.";
          return;
        }

        const [hour, minute] = checkbox.value.split(":").map(Number);
        const startTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
        const unavailable = getDateKeysInRange(startKey, endKey).some((dateKey) => {
          const startsAt = createManilaDateTime(dateKey, startTime);
          const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
          return !isValidMeetingPeriod(startsAt, endsAt)
            || hasScheduleConflict(startsAt, endsAt, linkedMeeting?.id);
        });
        if (unavailable) {
          checkbox.disabled = true;
          checkbox.title = "This time overlaps another schedule.";
          if (checkbox.checked) checkbox.checked = false;
        }
      });
    };

    const loadAvailabilityEvents = async () => {
      availabilityEventsReady = false;
      availabilityEventsError = "";
      let events;
      try {
        ({ events } = await api.request("/calendar/events?includeAvailability=true"));
      } catch (error) {
        availabilityEventsError = error.message;
        throw error;
      }
      availabilityCalendarEvents = events;
      availabilityEventsReady = true;
      updateAvailabilityTimeChoices();
      renderAvailabilityCalendar();
      saveAvailabilityButton.disabled = !linkedApplicationReady || Boolean(linkedMeeting);
      return true;
    };

    const renderAvailabilityCalendar = () => {
      const year = displayedAvailabilityMonth.getFullYear();
      const month = displayedAvailabilityMonth.getMonth();
      const firstWeekday = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      availabilityMonthLabel.textContent = displayedAvailabilityMonth.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric"
      });
      previousAvailabilityMonthButton.disabled = new Date(year, month, 1)
        <= new Date(today.getFullYear(), today.getMonth(), 1);
      availabilityCalendarGrid.replaceChildren();

      for (let cellIndex = 0; cellIndex < firstWeekday; cellIndex += 1) {
        const emptyCell = document.createElement("span");
        emptyCell.setAttribute("aria-hidden", "true");
        availabilityCalendarGrid.append(emptyCell);
      }

      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(year, month, day);
        const dateKey = toAvailabilityDateKey(date);
        const dayButton = document.createElement("button");
        dayButton.type = "button";
        dayButton.className = "availability-calendar-day";
        dayButton.textContent = String(day);
        dayButton.setAttribute("aria-label", date.toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric"
        }));
        const isRangeSelected = availabilityDate.value && availabilityEndDate.value
          && dateKey >= availabilityDate.value && dateKey <= availabilityEndDate.value;
        dayButton.setAttribute("aria-pressed", String(dateKey === availabilityDate.value || dateKey === availabilityEndDate.value));
        const unavailable = isUnavailableMeetingDate(dateKey);
        dayButton.disabled = dateKey < todayKey || unavailable;
        if (unavailable) {
          dayButton.classList.add("availability-date-blocked");
          dayButton.title = isMeetingBusinessDay(dateKey)
            ? "An all-day event occupies this date."
            : "The office is closed Friday through Sunday.";
        }
        if (dateKey === todayKey) dayButton.setAttribute("aria-current", "date");
        if (dateKey === availabilityDate.value) dayButton.classList.add("availability-range-start");
        if (dateKey === availabilityEndDate.value) dayButton.classList.add("availability-range-end");
        if (isRangeSelected) dayButton.classList.add("availability-range-selected");
        dayButton.addEventListener("click", () => {
          let nextStart = availabilityDate.value;
          let nextEnd = availabilityEndDate.value;
          if (!nextStart || nextEnd) {
            nextStart = dateKey;
            nextEnd = "";
          } else if (dateKey < nextStart) {
            nextEnd = nextStart;
            nextStart = dateKey;
          } else {
            nextEnd = dateKey;
          }
          const blockedDate = nextEnd ? isUnavailableMeetingRange(nextStart, nextEnd) : "";
          if (blockedDate) {
            availabilitySelectionError = isMeetingBusinessDay(blockedDate)
              ? `Cannot select this range: an all-day event occupies ${blockedDate}.`
              : `Cannot select this range: the office is closed on ${blockedDate}.`;
            calendarStatus.textContent = availabilitySelectionError;
          } else {
            availabilitySelectionError = "";
            availabilityDate.value = nextStart;
            availabilityEndDate.value = nextEnd;
            calendarStatus.textContent = "";
          }
          updateAvailabilityTimeChoices();
          renderAvailabilityCalendar();
        });
        availabilityCalendarGrid.append(dayButton);
      }

      const trailingCells = (7 - ((firstWeekday + daysInMonth) % 7)) % 7;
      for (let cellIndex = 0; cellIndex < trailingCells; cellIndex += 1) {
        const emptyCell = document.createElement("span");
        emptyCell.setAttribute("aria-hidden", "true");
        availabilityCalendarGrid.append(emptyCell);
      }

      if (availabilityDate.value && availabilityEndDate.value) {
        const startLabel = new Date(`${availabilityDate.value}T00:00:00`).toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
          year: "numeric"
        });
        const endLabel = new Date(`${availabilityEndDate.value}T00:00:00`).toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
          year: "numeric"
        });
        selectedAvailabilityDateLabel.textContent = availabilitySelectionError
          || `Selected: ${startLabel} – ${endLabel}`;
      } else if (availabilityDate.value) {
        selectedAvailabilityDateLabel.textContent = availabilitySelectionError
          || `Start: ${new Date(`${availabilityDate.value}T00:00:00`).toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric"
        })}. Choose an end date.`;
      } else {
        selectedAvailabilityDateLabel.textContent = availabilitySelectionError
          || "Select Monday–Thursday dates; days containing all-day events are blocked.";
      }
    };

    previousAvailabilityMonthButton.addEventListener("click", () => {
      displayedAvailabilityMonth = new Date(
        displayedAvailabilityMonth.getFullYear(),
        displayedAvailabilityMonth.getMonth() - 1,
        1
      );
      renderAvailabilityCalendar();
    });
    nextAvailabilityMonthButton.addEventListener("click", () => {
      displayedAvailabilityMonth = new Date(
        displayedAvailabilityMonth.getFullYear(),
        displayedAvailabilityMonth.getMonth() + 1,
        1
      );
      renderAvailabilityCalendar();
    });
    renderAvailabilityCalendar();
    saveAvailabilityButton.disabled = true;
    const availabilityEventsPromise = loadAvailabilityEvents().catch((error) => {
      availabilityEventsError = error.message;
      calendarStatus.dataset.state = "error";
      calendarStatus.textContent = `Could not load existing schedules. Scheduling is disabled until conflicts can be checked: ${error.message}`;
      saveAvailabilityButton.disabled = true;
      return false;
    });

    const loadLinkedMeeting = async () => {
      if (!await availabilityEventsPromise) {
        throw new Error("Existing schedules could not be loaded.");
      }
      const { application } = await api.request(`/applications/${encodeURIComponent(linkedApplicationId)}`);
      if (application.status !== "approved") {
        throw new Error("Only approved sponsor applications can be scheduled.");
      }
      linkedApplication = application;
      linkedMeeting = availabilityCalendarEvents.find((event) =>
        String(event.application_id) === String(linkedApplicationId)
      ) || null;
      linkedAvailability = availabilityCalendarEvents.filter((event) =>
        String(event.availability_application_id) === String(linkedApplicationId)
      );
      meetingApplicationStatus.hidden = true;
      meetingApplicationStatus.textContent = "";
      saveAvailabilityButton.textContent = "Notify Sponsor";
      saveAvailabilityButton.disabled = Boolean(linkedMeeting);

      if (linkedMeeting) {
        const start = new Date(linkedMeeting.starts_at);
        const end = new Date(linkedMeeting.ends_at);
        meetingCurrentStatus.hidden = false;
        meetingCurrentStatus.textContent = `Confirmed meeting: ${start.toLocaleString()}–${end.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit"
        })}${linkedMeeting.location ? ` at ${linkedMeeting.location}` : ""}. Cancel it before publishing new availability.`;
        cancelSponsorMeetingButton.hidden = false;
      } else {
        meetingCurrentStatus.textContent = "";
        meetingCurrentStatus.hidden = true;
        cancelSponsorMeetingButton.hidden = true;
      }
      linkedApplicationReady = true;
      saveAvailabilityButton.disabled = !availabilityEventsReady || Boolean(linkedMeeting);
      updateAvailabilityTimeChoices();
    };

    document.querySelector(".timeslot").addEventListener("change", updateAvailabilityTimeChoices);
    availabilityPublishedOkButton.addEventListener("click", () => {
      window.location.href = "Application.html?status=approved";
    });

    loadLinkedMeeting().catch((error) => {
      meetingApplicationStatus.hidden = false;
      meetingApplicationStatus.textContent = error.message;
      saveAvailabilityButton.disabled = true;
    });

    cancelSponsorMeetingButton.addEventListener("click", async () => {
      if (!linkedMeeting || !window.confirm("Cancel this confirmed sponsor meeting? The sponsor will be notified.")) return;
      cancelSponsorMeetingButton.disabled = true;
      calendarStatus.textContent = "Canceling the confirmed meeting...";
      try {
        const result = await api.request(`/calendar/meetings/${encodeURIComponent(linkedMeeting.id)}`, {
          method: "DELETE"
        });
        linkedMeeting = null;
        await loadAvailabilityEvents();
        await loadLinkedMeeting();
        calendarStatus.textContent = result.calendarSyncWarning || result.message;
      } catch (error) {
        calendarStatus.textContent = error.message;
        calendarStatus.dataset.state = "error";
      } finally {
        cancelSponsorMeetingButton.disabled = false;
      }
    });

    saveAvailabilityButton.addEventListener("click", async () => {
      calendarStatus.removeAttribute("data-state");
      const selectedDate = availabilityDate.value;
      const selectedEndDate = availabilityEndDate.value;
      const selectedTimes = [...document.querySelectorAll(".timeslot input:checked")];

      if (!selectedDate || !selectedEndDate) {
        calendarStatus.textContent = "Choose a start date and end date from the calendar.";
        availabilityCalendarGrid.querySelector("button:not(:disabled)")?.focus();
        return;
      }

      if (!availabilityEventsReady) {
        calendarStatus.textContent = "Existing schedules are unavailable. Refresh the page before scheduling.";
        calendarStatus.dataset.state = "error";
        saveAvailabilityButton.disabled = true;
        return;
      }

      if (selectedTimes.length === 0) {
        calendarStatus.textContent = "Select at least one available time.";
        return;
      }

      const location = "City Agriculture Office -Pagadian";
      const now = new Date();
      const slots = [];
      for (const dateKey of getDateKeysInRange(selectedDate, selectedEndDate)) {
        selectedTimes.forEach((checkbox) => {
          const [hour, minute] = checkbox.value.split(":").map(Number);
          const startsAt = createManilaDateTime(dateKey, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
          slots.push({ startsAt, endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000) });
        });
      }

      if (slots.length > 120) {
        calendarStatus.textContent = "Publish no more than 120 meeting slots at once. Narrow the date range or choose fewer times.";
        return;
      }
      if (slots.some((slot) => slot.startsAt <= now)) {
        calendarStatus.textContent = "Selected meeting times must be in the future.";
        return;
      }
      if (slots.some((slot) => hasScheduleConflict(slot.startsAt, slot.endsAt, linkedMeeting?.id))) {
        calendarStatus.textContent = "One or more selected times overlap another schedule. Choose another day or time.";
        calendarStatus.dataset.state = "error";
        return;
      }

      if (slots.some((slot) => !isValidMeetingPeriod(slot.startsAt, slot.endsAt))) {
        calendarStatus.textContent = "Availability must be scheduled Monday–Thursday and finish by 6:00 PM Manila time.";
        return;
      }

      saveAvailabilityButton.disabled = true;
      try {
        await api.request("/calendar/availability", {
          method: "POST",
          body: JSON.stringify({
            applicationId: linkedApplicationId,
            location,
            slots: slots.map((slot) => ({
              startsAt: slot.startsAt.toISOString(),
              endsAt: slot.endsAt.toISOString()
            }))
          })
        });
        document.querySelectorAll(".timeslot input:checked").forEach((checkbox) => {
          checkbox.checked = false;
        });
        availabilityPublishedDialog.showModal();
      } catch (error) {
        calendarStatus.textContent = error.message;
        calendarStatus.dataset.state = "error";
      } finally {
        saveAvailabilityButton.disabled = !availabilityEventsReady || !linkedApplicationReady || Boolean(linkedMeeting);
      }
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

    decisionButton.disabled = true;
    api.request(`/applications/${applicationId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    }).then(({ application }) => {
      const decisionPanel = document.querySelector(".decision");
      const acceptedState = document.getElementById("accepted-state");
      const rejectedState = document.getElementById("rejected-state");
      const statusField = document.querySelector('[data-application-field="status"]');
      const acceptedScheduleLink = document.getElementById("accepted-schedule-link");

      if (statusField) statusField.textContent = application.status;
      if (decisionPanel) decisionPanel.hidden = true;
      if (acceptedState) acceptedState.hidden = application.status !== "approved";
      if (rejectedState) rejectedState.hidden = application.status !== "rejected";
      if (acceptedScheduleLink && application.status === "approved") {
        acceptedScheduleLink.href = `schedule-availability.html?applicationId=${encodeURIComponent(application.id)}`;
      }
      sessionStorage.removeItem("amityGreensReviewApplicationId");
    }).catch((error) => {
      alert(error.message);
      decisionButton.disabled = false;
    });
  });
})();
