/* Shared API client; browser and Node tests use the exact same code. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ServoraAPI = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  class ApiError extends Error {
    constructor(message, status, code, fields) {
      super(message);
      this.name = "ApiError";
      this.status = status || 0;
      this.code = code || "NETWORK_ERROR";
      this.fields = fields || {};
    }
  }

  // Runs the actual asynchronous operation and emits the same phases the UI uses.
  async function withState(task, onState) {
    onState("loading");
    try {
      var data = await task();
      onState("success", data);
      return data;
    } catch (error) {
      onState("error", error);
      throw error;
    }
  }

  function createClient(options) {
    options = options || {};
    var base = new URL(options.baseUrl || new URL("api/", window.location.href));
    var fetcher = options.fetchImpl || globalThis.fetch.bind(globalThis);
    var timeout = options.timeoutMs || 9000;

    async function request(route, settings) {
      settings = settings || {};
      var url = new URL(route, base);
      if (settings.dataset) url.searchParams.set("dataset", settings.dataset);
      if (settings.simulate) url.searchParams.set("simulate", settings.simulate);
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, timeout);
      try {
        var headers = { Accept: "application/json" };
        var init = { method: settings.method || "GET", signal: controller.signal, cache: "no-store", headers: headers };
        if (settings.body !== undefined) {
          headers["Content-Type"] = "application/json";
          init.body = JSON.stringify(settings.body);
        }
        var response = await fetcher(url, init);
        var data;
        try { data = await response.json(); }
        catch (e) {
          if (controller.signal.aborted) throw e;
          throw new ApiError("The API did not return JSON. On your computer, use npm start instead of Live Server. On the hosted site, retry or check its deployment.", response.status, "INVALID_RESPONSE");
        }
        if (!response.ok) {
          var info = data && data.error || {};
          throw new ApiError(info.message || "The mock API returned an error. Try again.", response.status, info.code || "HTTP_ERROR", info.fields);
        }
        if (!data || data.synthetic !== true) throw new ApiError("The API response is missing its synthetic-data marker.", response.status, "INVALID_RESPONSE");
        return data;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (controller.signal.aborted) throw new ApiError("The API request timed out. Please try again.", 0, "TIMEOUT");
        throw new ApiError("Could not connect to the mock API. Check your connection and retry. For local use, make sure npm start is running.", 0, "NETWORK_ERROR");
      } finally {
        clearTimeout(timer);
      }
    }

    function checkBooking(booking) {
      if (!booking || booking.status !== "confirmed" || typeof booking.booking_id !== "string"
        || !/^DEMO-[0-9A-F-]{36}-\d{4}-\d{4}-\d{2}-\d{2}$/.test(booking.booking_id)
        || typeof booking.service_id !== "string" || typeof booking.name !== "string"
        || !Number.isInteger(booking.duration_min) || booking.duration_min <= 0
        || !Number.isFinite(booking.price) || booking.price < 0
        || typeof booking.booking_date !== "string" || typeof booking.available_slot !== "string") {
        throw new ApiError("The API returned an incomplete booking confirmation.", 0, "INVALID_RESPONSE");
      }
      return booking;
    }

    return {
      async listServices(settings) {
        var data = await request("services", settings);
        if (!Array.isArray(data.services) || data.count !== data.services.length) {
          throw new ApiError("The service API returned an invalid list.", 0, "INVALID_RESPONSE");
        }
        return data.services;
      },
      async getService(id, settings) {
        var data = await request("services/" + encodeURIComponent(id), settings);
        if (!data.service || data.service.service_id !== id) throw new ApiError("The API returned a different service.", 0, "INVALID_RESPONSE");
        return data.service;
      },
      async createBooking(values, settings) {
        // Deliberately omit names and email addresses entered in the demonstration form.
        var payload = { service_id: values.service_id, booking_date: values.booking_date, available_slot: values.available_slot };
        var data = await request("bookings", { method: "POST", body: payload, simulate: settings && settings.simulate });
        var booking = checkBooking(data.booking);
        if (booking.service_id !== payload.service_id || booking.booking_date !== payload.booking_date || booking.available_slot !== payload.available_slot) {
          throw new ApiError("The API returned a different booking. Please retry.", 0, "INVALID_RESPONSE");
        }
        return booking;
      },
      async getBooking(id, settings) {
        var data = await request("bookings/" + encodeURIComponent(id), settings);
        var booking = checkBooking(data.booking);
        if (booking.booking_id !== id) throw new ApiError("The API returned a different receipt.", 0, "INVALID_RESPONSE");
        return booking;
      }
    };
  }
  return { createClient: createClient, withState: withState, ApiError: ApiError };
});
