const { DateTime } = require("luxon");
const yaml = require("js-yaml");
const CleanCSS = require("clean-css");
const { minify: minifyJs } = require("terser");
const htmlmin = require("html-minifier-next");
const eleventyNavigationPlugin = require("@11ty/eleventy-navigation");

// Event dates and times are wall-clock times in Portland. Parse them in this zone
// so the output is identical no matter where the site is built or viewed.
const EVENT_ZONE = "America/Los_Angeles";

function toEventTime(value) {
  if (!value) return null;
  const dt = value instanceof Date
    ? DateTime.fromJSDate(value, { zone: EVENT_ZONE })
    : DateTime.fromISO(String(value).trim(), { zone: EVENT_ZONE });
  return dt.isValid ? dt : null;
}

const eventStart = item => toEventTime(item.data.startDate);
const eventStartMillis = item => {
  const start = eventStart(item);
  return start ? start.toMillis() : 0;
};

module.exports = function(eleventyConfig) {

  // Eleventy Navigation https://www.11ty.dev/docs/plugins/navigation/
  eleventyConfig.addPlugin(eleventyNavigationPlugin);

  // Configuration API: use eleventyConfig.addLayoutAlias(from, to) to add
  // layout aliases! Say you have a bunch of existing content using
  // layout: post. If you don’t want to rewrite all of those values, just map
  // post to a new file like this:
  // eleventyConfig.addLayoutAlias("post", "layouts/my_new_post_layout.njk");

  // Merge data instead of overriding
  // https://www.11ty.dev/docs/data-deep-merge/
  eleventyConfig.setDataDeepMerge(true);

  // Keep YAML timestamps (event dates and times) as plain strings instead of
  // converting them to Date objects, which would shift with the machine's time zone.
  eleventyConfig.setFrontMatterParsingOptions({
    engines: {
      yaml: {
        parse: str => yaml.load(str, { schema: yaml.CORE_SCHEMA })
      }
    }
  });

  eleventyConfig.addCollection("event", collection => {
    return collection
      .getFilteredByGlob("events/*.md")
      .sort((a, b) => eventStartMillis(a) - eventStartMillis(b));
  });

  eleventyConfig.addCollection("featuredEvent", collection => {
    return collection
      .getFilteredByGlob("events/*.md")
      .filter(item => item.data.featured);
  });

  eleventyConfig.addCollection("upcomingEvents", collection => {
    const now = DateTime.now();
    return collection
      .getFilteredByGlob("events/*.md")
      .filter(item => {
        const start = eventStart(item);
        return start && start > now;
      })
      .sort((a, b) => eventStartMillis(a) - eventStartMillis(b));
  });

  eleventyConfig.addCollection("pastEvents", collection => {
    const now = DateTime.now();
    return collection
      .getFilteredByGlob("events/*.md")
      .filter(item => {
        const start = eventStart(item);
        return start && start <= now;
      })
      .sort((a, b) => eventStartMillis(b) - eventStartMillis(a));
  });

  // Date formatting (human readable)
  eleventyConfig.addFilter("readableDate", value => {
    const dt = toEventTime(value);
    return dt ? dt.toFormat("dd LLL yyyy") : "";
  });

  // Date formatting (machine readable)
  eleventyConfig.addFilter("machineDate", value => {
    const dt = toEventTime(value);
    return dt ? dt.toFormat("yyyy-MM-dd") : "";
  });

  eleventyConfig.addFilter("eventDateRange", (startDate, endDate) => {
    const start = toEventTime(startDate);
    if (!start) return "";
    const end = toEventTime(endDate);
    if (!end) return start.toFormat("MMMM d, yyyy");
    if (start.hasSame(end, "day")) return start.toFormat("MMMM d, yyyy");
    if (start.hasSame(end, "month") && start.hasSame(end, "year")) {
      const days = [];
      let cur = start;
      while (cur <= end) {
        days.push(cur.day);
        cur = cur.plus({ days: 1 });
      }
      const dayStr =
        days.length > 2
          ? `${days.slice(0, -1).join(", ")}, ${days[days.length - 1]}`
          : days.join(", ");
      return `${start.toFormat("MMMM")} ${dayStr}, ${start.year}`;
    }
    return `${start.toFormat("MMMM d")} – ${end.toFormat("MMMM d, yyyy")}`;
  });

  eleventyConfig.addFilter("formatPerformanceDate", value => {
    const dt = toEventTime(value);
    return dt ? dt.toFormat("EEEE, MMMM d, yyyy · h:mm a") : "";
  });

  eleventyConfig.addFilter("isFuture", value => {
    const dt = toEventTime(value);
    return dt ? dt > DateTime.now() : false;
  });

  // Minify CSS
  eleventyConfig.addFilter("cssmin", function(code) {
    return new CleanCSS({}).minify(code).styles;
  });

  // Minify JS
  eleventyConfig.addFilter("jsmin", async function(code) {
    try {
      const result = await minifyJs(code);
      return result.code ?? code;
    } catch (err) {
      console.log("Terser error: ", err);
      return code;
    }
  });

  // Minify HTML output
  eleventyConfig.addTransform("htmlmin", function(content, outputPath) {
    if (typeof outputPath === "string" && outputPath.indexOf(".html") > -1) {
      let minified = htmlmin.minify(content, {
        useShortDoctype: true,
        removeComments: true,
        collapseWhitespace: true
      });
      return minified;
    }
    return content;
  });

  // Don't process folders with static assets e.g. images
  eleventyConfig.addPassthroughCopy("favicon.ico");
  eleventyConfig.addPassthroughCopy("static/img");
  eleventyConfig.addPassthroughCopy("static/fonts");
  eleventyConfig.addPassthroughCopy("admin/");
  // We additionally output a copy of our CSS for use in Decap CMS previews
  eleventyConfig.addPassthroughCopy("_includes/assets/css/inline.css");

  /* Markdown Plugins */
  let markdownIt = require("markdown-it");
  let markdownItAnchor = require("markdown-it-anchor");
  let options = {
    breaks: true,
    linkify: true
  };
  let opts = {
    permalink: false
  };
  const markdownLibrary = markdownIt(options).use(markdownItAnchor, opts);

  eleventyConfig.setLibrary("md", markdownLibrary);

  eleventyConfig.addFilter("markdown", content => {
    if (!content) return "";
    return markdownLibrary.render(content);
  });

  return {
    templateFormats: ["md", "njk", "liquid"],

    // If your site lives in a different subdirectory, change this.
    // Leading or trailing slashes are all normalized away, so don’t worry about it.
    // If you don’t have a subdirectory, use "" or "/" (they do the same thing)
    // This is only used for URLs (it does not affect your file structure)
    pathPrefix: "/",

    markdownTemplateEngine: "liquid",
    htmlTemplateEngine: "njk",
    dataTemplateEngine: "njk",
    dir: {
      input: ".",
      includes: "_includes",
      data: "_data",
      output: "_site"
    }
  };
};
