function validUrl(url) {
  const pattern =
    /^https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,63}\b(?:[-a-zA-Z0-9()@:%_\+.~#?&\/=]*)$/;

  if (pattern.test(url)) {
    return true;
  }
  return false;
}

module.exports = { validUrl };
