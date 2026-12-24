// text in char arrays, and memory functions
void setup() {
  Serial.begin(9600);
  char s[] = "LED,13;on";
  char *t = strtok(s, ",;");
  while (t != NULL) { Serial.println(t); t = strtok(NULL, ",;"); }
  Serial.println(s);
  char a[10]; memset(a, 'z', 3); a[3] = 0; Serial.println(a);
  Serial.println(strstr("hello", "ll")); Serial.println(strstr("hello", "x") == NULL);
  Serial.println(strchr("hello", 'l')); Serial.println(strrchr("a/b/c", '/'));
  int v[3] = { 1, 2, 3 }, w[3];
  memcpy(w, v, sizeof(v)); Serial.println(w[2]);
  memset(w, 0, sizeof(w)); Serial.println(w[2]);
  memset(w, 255, sizeof(w)); Serial.println(w[1]);
  strcpy(a, "ab"); strcat(a, "cd"); Serial.println(a); Serial.println(strlen(a)); Serial.println(strcmp(a, "abcd"));
  Serial.println(strncmp("abc", "abd", 2)); Serial.println(strcasecmp("AbC", "aBc")); Serial.println(atoi("42") + 1); Serial.println(atof("2.5"));
  Serial.println((char)toupper('a')); Serial.println((char)tolower('Q')); Serial.println(isDigit('5') ? 1 : 0); Serial.println(isAlpha('5') ? 1 : 0);
  const char* m = "a"; m = "b"; Serial.println(m);
  const char* names[] = { "red", "green" }; Serial.println(names[1]);
  Serial.println("#END");
}
void loop() {}
