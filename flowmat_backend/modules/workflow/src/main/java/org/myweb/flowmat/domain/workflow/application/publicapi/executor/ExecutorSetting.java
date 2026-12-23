package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import java.util.List;

/**
 * One field of an executor's settings, as a screen draws it (ADR-096). {@code name} is the key in the node's config,
 * {@code label} and the choices' labels are English and translated by the screen. {@code min} and {@code max} bound an
 * {@code INTEGER}. A field with {@code dependsOn} belongs to the config only while that field holds one of
 * {@code dependsOnValues}. This describes the config for people; {@link NodeExecutor#validateConfig} still decides.
 */
public record ExecutorSetting(String name, String label, Type type, boolean required, Long min, Long max,
    List<Choice> choices, String dependsOn, List<String> dependsOnValues) {

    /** {@code JSON}: an object or list typed as JSON text. */
    public enum Type { CHOICE, INTEGER, NUMBER, JSON }

    public record Choice(String value, String label) { }

    public ExecutorSetting {
        choices = choices == null ? List.of() : List.copyOf(choices);
        dependsOnValues = dependsOnValues == null ? List.of() : List.copyOf(dependsOnValues);
    }

    public static ExecutorSetting choice(String name, String label, boolean required, Choice... choices) {
        return new ExecutorSetting(name, label, Type.CHOICE, required, null, null, List.of(choices), null, null);
    }

    public static ExecutorSetting integer(String name, String label, long min, long max) {
        return new ExecutorSetting(name, label, Type.INTEGER, true, min, max, null, null, null);
    }

    public static ExecutorSetting number(String name, String label) {
        return new ExecutorSetting(name, label, Type.NUMBER, true, null, null, null, null, null);
    }

    public static ExecutorSetting json(String name, String label, boolean required) {
        return new ExecutorSetting(name, label, Type.JSON, required, null, null, null, null, null);
    }

    /** This field, used only while {@code field} holds one of {@code values}. */
    public ExecutorSetting when(String field, String... values) {
        return new ExecutorSetting(name, label, type, required, min, max, choices, field, List.of(values));
    }
}
