//! Questions Antigravity asks the user (ACP `elicitation/create`, announced by the `elicitation.form` capability).
//!
//! They are shown with Claude Code's question card: the form becomes an `AskUserQuestion` input, the chosen labels
//! are translated back to the form's values. Without the capability, `ask_question` ends the turn and agy takes the
//! next message as the answer to every question at once.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

/// Name under which agy's `ask_question` is reported, so every view treats it like Claude Code's.
pub const TOOL_NAME: &str = "AskUserQuestion";

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Text,
    Number,
    Boolean,
    List,
}

#[derive(Debug, Clone)]
struct Field {
    key: String,
    question: String,
    kind: Kind,
    /// (value sent back, label shown).
    options: Vec<(Value, String)>,
    /// Companion field for a free answer (`q1_other`).
    other: Option<String>,
}

/// A pending form: what to show, and how to translate the answers.
#[derive(Debug, Clone)]
pub struct Form {
    fields: Vec<Field>,
}

fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn choices(schema: &Value) -> Vec<(Value, String)> {
    let label = |v: &Value| v.as_str().map_or_else(|| v.to_string(), str::to_string);
    if let Some(list) = schema.get("oneOf").or_else(|| schema.get("anyOf")).and_then(Value::as_array) {
        return list
            .iter()
            .filter_map(|o| {
                let value = o.get("const")?;
                Some((value.clone(), text(o, "title").unwrap_or_else(|| label(value))))
            })
            .collect();
    }
    let names = schema.get("enumNames").and_then(Value::as_array);
    schema
        .get("enum")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(i, value)| {
            let name = names.and_then(|n| n.get(i)).and_then(Value::as_str);
            (value.clone(), name.map_or_else(|| label(value), str::to_string))
        })
        .collect()
}

impl Form {
    /// None: not a form Neuron can show (link to open, empty form).
    pub fn parse(params: &Value) -> Option<Form> {
        if params.get("mode").and_then(Value::as_str).is_some_and(|m| m != "form") {
            return None;
        }
        let properties = params.pointer("/requestedSchema/properties").and_then(Value::as_object)?;
        let companion = |key: &str| {
            let other = format!("{key}_other");
            properties.contains_key(&other).then_some(other)
        };
        let mut fields: Vec<Field> = Vec::new();
        for (key, schema) in properties {
            if key.strip_suffix("_other").is_some_and(|base| properties.contains_key(base)) {
                continue;
            }
            let (kind, options) = match schema.get("type").and_then(Value::as_str) {
                Some("array") => (Kind::List, choices(schema.get("items").unwrap_or(&Value::Null))),
                Some("boolean") => (
                    Kind::Boolean,
                    vec![(json!(true), crate::tr!("Oui", "Yes")), (json!(false), crate::tr!("Non", "No"))],
                ),
                Some("number" | "integer") => (Kind::Number, choices(schema)),
                _ => (Kind::Text, choices(schema)),
            };
            let mut question =
                text(schema, "title").or_else(|| text(schema, "description")).unwrap_or_else(|| key.clone());
            // Answers come back by question: two identical ones must stay apart.
            if fields.iter().any(|f| f.question == question) {
                question = format!("{question} ({key})");
            }
            fields.push(Field { key: key.clone(), question, kind, options, other: companion(key) });
        }
        // serde_json sorts the keys (« q10 » before « q2 »).
        fields.sort_by_key(|f| f.key.strip_prefix('q').and_then(|n| n.parse::<u32>().ok()).unwrap_or(u32::MAX));
        (!fields.is_empty()).then_some(Form { fields })
    }

    /// The form as an `AskUserQuestion` input.
    pub fn input(&self) -> Value {
        let questions: Vec<Value> = self
            .fields
            .iter()
            .map(|f| {
                json!({
                    "question": f.question,
                    "options": f.options.iter().map(|(_, label)| json!({ "label": label })).collect::<Vec<_>>(),
                    "multiSelect": f.kind == Kind::List,
                })
            })
            .collect();
        json!({ "questions": questions })
    }

    /// Form content for the user's answers (question → labels joined with « , », or a free answer).
    pub fn content(&self, answers: &HashMap<String, String>) -> Value {
        let mut content = Map::new();
        for f in &self.fields {
            let Some(answer) = answers.get(&f.question).map(|a| a.trim()).filter(|a| !a.is_empty()) else { continue };
            let (picked, free) = if f.kind == Kind::List {
                split_labels(answer, &f.options)
            } else {
                match f.options.iter().find(|(_, label)| label == answer) {
                    Some((value, _)) => (vec![value.clone()], None),
                    None => (Vec::new(), Some(answer)),
                }
            };
            if f.kind == Kind::List {
                let mut list = picked;
                // Nowhere else to put it.
                list.extend(free.filter(|_| f.other.is_none()).map(|t| json!(t)));
                if !list.is_empty() {
                    content.insert(f.key.clone(), Value::Array(list));
                }
            } else if let Some(value) = picked.into_iter().next() {
                content.insert(f.key.clone(), value);
            } else if let Some(t) = free.filter(|_| f.other.is_none()) {
                let number = (f.kind == Kind::Number).then(|| t.replace(',', ".")).and_then(|n| {
                    n.parse::<i64>().map(|i| json!(i)).or_else(|_| n.parse::<f64>().map(|x| json!(x))).ok()
                });
                content.insert(f.key.clone(), number.unwrap_or_else(|| json!(t)));
            }
            if let (Some(other), Some(t)) = (&f.other, free) {
                content.insert(other.clone(), json!(t));
            }
        }
        Value::Object(content)
    }

    /// Tool output for the conversation, in Claude Code's format (`"question"="answer"`), read by the front.
    pub fn summary(&self, answers: &HashMap<String, String>) -> String {
        let quote = |s: &str| format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""));
        let pairs: Vec<String> = self
            .fields
            .iter()
            .filter_map(|f| answers.get(&f.question).map(|a| format!("{}={}", quote(&f.question), quote(a))))
            .collect();
        pairs.join(", ")
    }
}

/// Splits « A, B, free text » into the values of the known labels (which may contain commas) and the rest.
fn split_labels<'a>(answer: &'a str, options: &[(Value, String)]) -> (Vec<Value>, Option<&'a str>) {
    let mut picked = Vec::new();
    let mut rest = answer;
    while !rest.is_empty() {
        let next = options
            .iter()
            .filter_map(|(value, label)| {
                let after = rest.strip_prefix(label.as_str())?;
                let after = if after.is_empty() { after } else { after.strip_prefix(", ")? };
                Some((label.len(), value, after))
            })
            .max_by_key(|(len, ..)| *len);
        let Some((_, value, after)) = next else { break };
        picked.push(value.clone());
        rest = after;
    }
    (picked, (!rest.is_empty()).then_some(rest))
}

/// agy's `ask_question` arguments as an `AskUserQuestion` input.
pub fn tool_input(input: &Value) -> Value {
    let questions: Vec<Value> = input
        .get("questions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|q| {
            let options: Vec<Value> = q
                .get("options")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .map(|o| o.as_str().map_or_else(|| o.clone(), |label| json!({ "label": label })))
                .collect();
            Some(json!({
                "question": text(q, "question")?,
                "options": options,
                "multiSelect": q.get("is_multi_select").and_then(Value::as_bool).unwrap_or(false),
            }))
        })
        .collect();
    json!({ "questions": questions })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Real request of agy 1.6.2 (shortened).
    fn request() -> Value {
        json!({
            "mode": "form",
            "message": "The agent has 3 questions.",
            "requestedSchema": { "type": "object", "properties": {
                "q1": { "type": "string", "title": "Couleur ?",
                        "oneOf": [{ "const": "1", "title": "rouge" }, { "const": "2", "title": "bleu" }] },
                "q1_other": { "type": "string", "title": "Other" },
                "q2": { "type": "array", "title": "Garnitures ?", "items": { "anyOf": [
                        { "const": "1", "title": "fromage" }, { "const": "2", "title": "olives, vertes" },
                        { "const": "3", "title": "thon" }] } },
                "q2_other": { "type": "string", "title": "Other" }
            } }
        })
    }

    fn answers(list: &[(&str, &str)]) -> HashMap<String, String> {
        list.iter().map(|(q, a)| ((*q).to_string(), (*a).to_string())).collect()
    }

    #[test]
    fn a_form_becomes_claude_questions() {
        let input = Form::parse(&request()).unwrap().input();
        assert_eq!(
            input,
            json!({ "questions": [
                { "question": "Couleur ?", "options": [{ "label": "rouge" }, { "label": "bleu" }], "multiSelect": false },
                { "question": "Garnitures ?", "multiSelect": true,
                  "options": [{ "label": "fromage" }, { "label": "olives, vertes" }, { "label": "thon" }] },
            ] })
        );
    }

    #[test]
    fn labels_and_free_answers_go_back_to_their_fields() {
        let form = Form::parse(&request()).unwrap();
        assert_eq!(
            form.content(&answers(&[("Couleur ?", "bleu"), ("Garnitures ?", "olives, vertes, thon, du miel, chaud")])),
            json!({ "q1": "2", "q2": ["2", "3"], "q2_other": "du miel, chaud" })
        );
        assert_eq!(form.content(&answers(&[("Couleur ?", "vert")])), json!({ "q1_other": "vert" }));
    }

    #[test]
    fn plain_forms_keep_their_types_and_order() {
        let form = Form::parse(&json!({ "requestedSchema": { "properties": {
            "q10": { "type": "boolean", "title": "Same" },
            "q2": { "type": "integer", "title": "Same" },
            "name": { "type": "string" }
        } } }))
        .unwrap();
        let order: Vec<&str> = form.fields.iter().map(|f| f.key.as_str()).collect();
        assert_eq!(order, ["q2", "q10", "name"]);
        let yes = form.fields[1].options[0].1.clone();
        let questions: Vec<String> = form.fields.iter().map(|f| f.question.clone()).collect();
        assert_ne!(questions[0], questions[1]);
        assert_eq!(
            form.content(&answers(&[(&questions[0], "12"), (&questions[1], &yes), ("name", "Neuron")])),
            json!({ "q2": 12, "q10": true, "name": "Neuron" })
        );
    }

    #[test]
    fn links_and_empty_forms_are_not_shown() {
        assert!(Form::parse(&json!({ "mode": "url", "url": "https://example.com" })).is_none());
        assert!(Form::parse(&json!({ "requestedSchema": { "properties": {} } })).is_none());
    }
}
