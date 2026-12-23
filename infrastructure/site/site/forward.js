// Emailed links point at "/", with the place to open after the "#".
location.replace(`/studio${location.search}${location.hash}`);
