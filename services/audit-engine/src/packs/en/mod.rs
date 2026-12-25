pub mod ast;
pub mod coherence;
pub mod grammar;
pub mod semantic;
pub mod speech;
pub mod spell;
pub mod task;

use std::path::Path;

use crate::pipeline::{
    AstStage, CoherenceStage, GrammarStage, LanguagePack, SemanticStage, SpeechStage, SpellStage,
    TaskStage,
};

pub struct EnglishLanguagePack {
    spell: spell::EnglishSpellStage,
    ast: ast::EnglishAstStage,
    grammar: grammar::EnglishGrammarStage,
    coherence: coherence::EnglishCoherenceStage,
    semantic: semantic::EnglishSemanticStage,
    task: task::EnglishTaskStage,
    speech: speech::EnglishSpeechStage,
}

impl EnglishLanguagePack {
    pub fn load(data_dir: &Path) -> Result<Self, String> {
        let dict_path = data_dir.join("en_freq_82k.txt");
        let spell = spell::EnglishSpellStage::load_from_file(&dict_path)?;
        Ok(Self {
            spell,
            ast: ast::EnglishAstStage,
            grammar: grammar::EnglishGrammarStage::new(),
            coherence: coherence::EnglishCoherenceStage,
            semantic: semantic::EnglishSemanticStage,
            task: task::EnglishTaskStage,
            speech: speech::EnglishSpeechStage,
        })
    }
}

impl LanguagePack for EnglishLanguagePack {
    fn lang_code(&self) -> &'static str {
        "en"
    }

    fn version(&self) -> &'static str {
        "rust-en-phase-a-0.1.0"
    }

    fn spell(&self) -> &dyn SpellStage {
        &self.spell
    }

    fn ast(&self) -> &dyn AstStage {
        &self.ast
    }

    fn grammar(&self) -> &dyn GrammarStage {
        &self.grammar
    }

    fn coherence(&self) -> &dyn CoherenceStage {
        &self.coherence
    }

    fn semantic(&self) -> &dyn SemanticStage {
        &self.semantic
    }

    fn task(&self) -> &dyn TaskStage {
        &self.task
    }

    fn speech(&self) -> &dyn SpeechStage {
        &self.speech
    }
}
