const createSingleFlightTask = (task) => {
  let inFlight = null;

  return () => {
    if (!inFlight) {
      inFlight = Promise.resolve()
        .then(task)
        .finally(() => {
          inFlight = null;
        });
    }

    return inFlight;
  };
};

module.exports = createSingleFlightTask;
